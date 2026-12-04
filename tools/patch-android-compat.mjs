#!/usr/bin/env node
// Idempotent Android compatibility patches for the bundled @deepseek-ai runtime.
// Restores the 1.2.1 Android patches (hard-link fallbacks, O_RDONLY dir-fsync
// EACCES tolerance, workspace-controller Android Documents fallback, flock
// fallback, and dsh-web-frontend KokonaBridge/background shim) so npm upgrades
// never silently drop them.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const runtime = process.argv[2];
const bgSrc = process.argv[3];
if (!runtime || !bgSrc) {
  console.error('usage: patch-android-compat.mjs <runtime-dir> <kokona-bg.jpg>');
  process.exit(2);
}

const HARD_LINK_HELPER = `function isHardLinkUnavailable(error) {
\tconst code = error instanceof Error && "code" in error ? error.code : void 0;
\treturn code === "EACCES" || code === "EPERM" || code === "ENOTSUP"
\t\t|| code === "EOPNOTSUPP" || code === "EXDEV" || code === "EMLINK"
\t\t|| code === "ENOSYS";
}`;

function replaceOnce(src, label, target, replacement, alreadyMarker) {
  if (alreadyMarker && src.includes(alreadyMarker)) {
    return { text: src, changed: false };
  }
  const hits = src.split(target).length - 1;
  if (hits === 1) {
    return { text: src.replace(target, replacement), changed: true };
  }
  if (hits === 0 && src.includes(replacement)) {
    return { text: src, changed: false };
  }
  throw new Error(`${label}: expected 1 match, found ${hits}`);
}

function patchFile(relPath, fn) {
  const full = join(runtime, relPath);
  if (!existsSync(full)) {
    throw new Error(`missing target file: ${full}`);
  }
  const orig = readFileSync(full, 'utf8');
  const next = fn(orig, full);
  if (next !== orig) {
    writeFileSync(full, next);
    console.error(`android-compat: patched ${relPath}`);
  } else {
    console.error(`android-compat: already patched ${relPath}`);
  }
}

// 1. dsh-fs-local: hard-link fallback in writeFileAtomic (createIfAbsent).
patchFile('lib/node_modules/@deepseek-ai/dsh-fs-local/lib/index.js', (src) => {
  if (src.includes('isHardLinkUnavailable')) return src;
  let out = src;
  out = replaceOnce(
    out,
    'dsh-fs-local node:fs import',
    'import { createReadStream, realpath } from "node:fs";',
    'import { createReadStream, constants as fsConstants, realpath } from "node:fs";',
    'fsConstants'
  ).text;
  out = replaceOnce(
    out,
    'dsh-fs-local node:fs/promises import',
    'import { chmod, link, lstat, mkdir, open, readFile, readdir, rename, rm, stat } from "node:fs/promises";',
    'import { chmod, copyFile, link, lstat, mkdir, open, readFile, readdir, rename, rm, stat } from "node:fs/promises";',
    'copyFile'
  ).text;
  out = replaceOnce(
    out,
    'dsh-fs-local helper insertion',
    'function isEEXIST(error) {\n\treturn error instanceof Error && "code" in error && error.code === "EEXIST";\n}',
    `function isEEXIST(error) {\n\treturn error instanceof Error && "code" in error && error.code === "EEXIST";\n}\n${HARD_LINK_HELPER}`
  ).text;
  out = replaceOnce(
    out,
    'dsh-fs-local createIfAbsent link fallback',
    `\t\tif (options.createIfAbsent) try {\n\t\t\tawait linkFile(tempPath, absolutePath);\n\t\t} catch (error) {\n\t\t\tawait throwGuardedCreateFailure(error, absolutePath, displayPath, inspectPublicationTarget);\n\t\t}`,
    `\t\tif (options.createIfAbsent) try {\n\t\t\tawait linkFile(tempPath, absolutePath);\n\t\t} catch (error) {\n\t\t\tif (!isHardLinkUnavailable(error)) await throwGuardedCreateFailure(error, absolutePath, displayPath, inspectPublicationTarget);\n\t\t\telse try {\n\t\t\t\tawait copyFile(tempPath, absolutePath, fsConstants.COPYFILE_EXCL);\n\t\t\t} catch (copyError) {\n\t\t\t\tawait throwGuardedCreateFailure(copyError, absolutePath, displayPath, inspectPublicationTarget);\n\t\t\t}\n\t\t}`
  ).text;
  return out;
});

// 2. dsh-attachment-local: O_RDONLY ancestor dir tolerance + hard-link fallbacks.
patchFile('lib/node_modules/@deepseek-ai/dsh-attachment-local/lib/index.js', (src) => {
  if (src.includes('isHardLinkUnavailable')) return src;
  let out = src;
  out = replaceOnce(
    out,
    'dsh-attachment-local node:fs/promises import',
    'import { chmod, link, mkdir, open, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";',
    'import { chmod, copyFile, link, mkdir, open, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";',
    'copyFile'
  ).text;
  out = replaceOnce(
    out,
    'dsh-attachment-local syncDirectory',
    `async function syncDirectory(path) {\n\t/* v8 ignore next -- Windows cannot open directory handles; NTFS metadata journaling owns entry durability there. */\n\tif (process.platform === "win32") return;\n\t/* v8 ignore start -- Windows cannot exercise directory fsync; POSIX behavior tests enforce this peer. */\n\tconst handle = await open(path, constants.O_RDONLY);\n\ttry {\n\t\tawait handle.sync();\n\t} finally {\n\t\tawait handle.close();\n\t}\n\t/* v8 ignore stop */\n}`,
    `async function syncDirectory(path) {\n\t/* v8 ignore next -- Windows cannot open directory handles; NTFS metadata journaling owns entry durability there. */\n\tif (process.platform === "win32") return;\n\t/* v8 ignore start -- Windows cannot exercise directory fsync; POSIX behavior tests enforce this peer. */\n\tlet handle;\n\ttry {\n\t\thandle = await open(path, constants.O_RDONLY);\n\t} catch (error) {\n\t\tconst code = error?.code;\n\t\tif (code === "EACCES" || code === "EPERM" || code === "EINVAL"\n\t\t\t|| code === "ENOTSUP" || code === "EOPNOTSUPP") return;\n\t\tthrow error;\n\t}\n\ttry {\n\t\tawait handle.sync();\n\t} finally {\n\t\tawait handle.close();\n\t}\n\t/* v8 ignore stop */\n}`
  ).text;
  out = replaceOnce(
    out,
    'dsh-attachment-local publishImmutableAlias',
    `async function publishImmutableAlias(root, source, target, sha256) {\n\tconst parent = dirname(target);\n\ttry {\n\t\tawait ensureDurableDirectory(parent, await ensureDurableHome(dirname(dirname(resolve(root)))));\n\t\ttry {\n\t\t\tawait link(source, target);\n\t\t} catch (error) {\n\t\t\t/* v8 ignore next -- Private same-filesystem directories make EEXIST the only recoverable link race. */\n\t\t\tif (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;\n\t\t\tif (await digestFile(target) !== sha256) throw new AttachmentError("Stored attachment failed integrity verification.", "ATTACHMENT_CORRUPT");\n\t\t}`,
    `${HARD_LINK_HELPER}\nasync function publishImmutableAlias(root, source, target, sha256) {\n\tconst parent = dirname(target);\n\ttry {\n\t\tawait ensureDurableDirectory(parent, await ensureDurableHome(dirname(dirname(resolve(root)))));\n\t\ttry {\n\t\t\tawait link(source, target);\n\t\t} catch (error) {\n\t\t\tif (isHardLinkUnavailable(error)) try {\n\t\t\t\tawait copyFile(source, target, constants.COPYFILE_EXCL);\n\t\t\t} catch (copyError) {\n\t\t\t\tif (!(copyError instanceof Error && "code" in copyError && copyError.code === "EEXIST")) throw copyError;\n\t\t\t\tif (await digestFile(target) !== sha256) throw new AttachmentError("Stored attachment failed integrity verification.", "ATTACHMENT_CORRUPT");\n\t\t\t} else {\n\t\t\t\t/* v8 ignore next -- Private same-filesystem directories make EEXIST the only recoverable link race. */\n\t\t\t\tif (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;\n\t\t\t\tif (await digestFile(target) !== sha256) throw new AttachmentError("Stored attachment failed integrity verification.", "ATTACHMENT_CORRUPT");\n\t\t\t}\n\t\t}`
  ).text;
  out = replaceOnce(
    out,
    'dsh-attachment-local publishStagedObject',
    `async function publishStagedObject(root, target, staged) {\n\tconst parent = dirname(target);\n\ttry {\n\t\tawait ensureDurableDirectory(parent, staged.boundary);\n\t\ttry {\n\t\t\tawait link(staged.path, target);\n\t\t} catch (error) {\n\t\t\t/* v8 ignore next -- Private same-filesystem directories make EEXIST the only recoverable link race. */\n\t\t\tif (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;\n\t\t\tif (await digestFile(target) !== staged.sha256) throw new AttachmentError("Stored attachment failed integrity verification.", "ATTACHMENT_CORRUPT");\n\t\t}\n\t\tawait unlink(staged.path);`,
    `async function publishStagedObject(root, target, staged) {\n\tconst parent = dirname(target);\n\ttry {\n\t\tawait ensureDurableDirectory(parent, staged.boundary);\n\t\tlet moved = false;\n\t\ttry {\n\t\t\tawait link(staged.path, target);\n\t\t} catch (error) {\n\t\t\tif (isHardLinkUnavailable(error)) {\n\t\t\t\tawait rename(staged.path, target);\n\t\t\t\tmoved = true;\n\t\t\t} else {\n\t\t\t\t/* v8 ignore next -- Private same-filesystem directories make EEXIST the only recoverable link race. */\n\t\t\t\tif (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;\n\t\t\t\tif (await digestFile(target) !== staged.sha256) throw new AttachmentError("Stored attachment failed integrity verification.", "ATTACHMENT_CORRUPT");\n\t\t\t}\n\t\t}\n\t\tif (!moved) await unlink(staged.path);`
  ).text;
  return out;
});

// 3. dsh-session-persistence-jsonl: hard-link fallbacks in publishGeneration & materialize.
patchFile('lib/node_modules/@deepseek-ai/dsh-session-persistence-jsonl/lib/index.js', (src) => {
  if (src.includes('isHardLinkUnavailable')) return src;
  let out = src;
  out = replaceOnce(
    out,
    'dsh-session-persistence-jsonl node:fs/promises import',
    'import { link, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rm, stat, truncate } from "node:fs/promises";',
    'import { copyFile, link, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, stat, truncate } from "node:fs/promises";',
    'copyFile'
  ).text;
  out = replaceOnce(
    out,
    'dsh-session-persistence-jsonl helper',
    'function isEEXIST(error) {\n\treturn error?.code === "EEXIST";\n}',
    `function isEEXIST(error) {\n\treturn error?.code === "EEXIST";\n}\n${HARD_LINK_HELPER}`
  ).text;
  out = replaceOnce(
    out,
    'dsh-session-persistence-jsonl publishGeneration link',
    `\ttry {\n\t\tawait internals.fs.link(staged, currentPath);\n\t} catch (error) {\n\t\t/* v8 ignore else -- a non-collision filesystem error propagates unchanged. */\n\t\tif (isEEXIST(error)) return false;\n\t\t/* v8 ignore next -- the filesystem error is already complete. */\n\t\tthrow error;\n\t}`,
    `\ttry {\n\t\tawait internals.fs.link(staged, currentPath);\n\t} catch (error) {\n\t\t/* v8 ignore else -- a non-collision filesystem error propagates unchanged. */\n\t\tif (isEEXIST(error)) return false;\n\t\tif (!isHardLinkUnavailable(error)) throw error;\n\t\ttry {\n\t\t\tawait copyFile(staged, currentPath, 1 /* COPYFILE_EXCL */);\n\t\t} catch (copyError) {\n\t\t\tif (isEEXIST(copyError)) return false;\n\t\t\tthrow copyError;\n\t\t}\n\t}`
  ).text;
  out = replaceOnce(
    out,
    'dsh-session-persistence-jsonl materializePosix link',
    `\t\ttry {\n\t\t\tawait link(tmp, finalPath);\n\t\t\tlinked = true;\n\t\t} finally {`,
    `\t\ttry {\n\t\t\tawait link(tmp, finalPath);\n\t\t\tlinked = true;\n\t\t} catch (error) {\n\t\t\tif (!isHardLinkUnavailable(error)) throw error;\n\t\t\tawait rename(tmp, finalPath);\n\t\t\tlinked = true;\n\t\t} finally {`
  ).text;
  return out;
});

// 4. dsh-storage-json: tolerate EACCES/EPERM/EINVAL/ENOTSUP/EOPNOTSUPP in fsyncDirectory.
patchFile('lib/node_modules/@deepseek-ai/dsh-storage-json/lib/index.js', (src) => {
  if (src.includes('KHA_STORAGE_JSON_FSYNC')) return src;
  return replaceOnce(
    src,
    'dsh-storage-json fsyncDirectory',
    `async function fsyncDirectory(path) {\n\tif (process.platform === "win32") return;\n\tconst handle = await open(path, "r");\n\ttry {\n\t\tawait handle.sync();\n\t} finally {\n\t\tawait handle.close();\n\t}\n}`,
    `/* KHA_STORAGE_JSON_FSYNC */\nasync function fsyncDirectory(path) {\n\tif (process.platform === "win32") return;\n\tlet handle;\n\ttry {\n\t\thandle = await open(path, "r");\n\t} catch (error) {\n\t\tconst code = error?.code;\n\t\tif (code === "EACCES" || code === "EPERM" || code === "EINVAL"\n\t\t\t|| code === "ENOTSUP" || code === "EOPNOTSUPP") return;\n\t\tthrow error;\n\t}\n\ttry {\n\t\tawait handle.sync();\n\t} finally {\n\t\tawait handle.close();\n\t}\n}`
  ).text;
});

// 5. dsh-api-workspace-controller: Android Documents dir fallback (no xdg-user-dir).
patchFile('lib/node_modules/@deepseek-ai/dsh-api-workspace-controller/lib/index.js', (src) => {
  if (src.includes('case "android":')) return src;
  return replaceOnce(
    src,
    'dsh-api-workspace-controller linux branch',
    `\t\t\tcase "linux":\n\t\t\t\t({stdout} = await run("xdg-user-dir", ["DOCUMENTS"], signal, "hidden"));\n\t\t\t\tbreak;`,
    `\t\t\tcase "linux":\n\t\t\tcase "android":\n\t\t\t\ttry {\n\t\t\t\t\t({stdout} = await run("xdg-user-dir", ["DOCUMENTS"], signal, "hidden"));\n\t\t\t\t} catch {\n\t\t\t\t\tstdout = paths.join(internals.home ?? homedir(), "Documents");\n\t\t\t\t}\n\t\t\t\tbreak;`
  ).text;
});

const defaultDirTypes = 'lib/node_modules/@deepseek-ai/dsh-api-workspace-controller/lib/types/default-directory.js';
if (existsSync(join(runtime, defaultDirTypes))) {
  patchFile(defaultDirTypes, (src) => {
    if (src.includes("case 'android':")) return src;
    return replaceOnce(
      src,
      'dsh-api-workspace-controller/lib/types/default-directory.js',
      `            case 'linux':\n                ({ stdout } = await run('xdg-user-dir', ['DOCUMENTS'], signal, 'hidden'));\n                break;`,
      `            case 'linux':\n            case 'android':\n                try {\n                    ({ stdout } = await run('xdg-user-dir', ['DOCUMENTS'], signal, 'hidden'));\n                } catch {\n                    stdout = paths.join(internals.home ?? homedir(), 'Documents');\n                }\n                break;`
    ).text;
  });
}

// 6. node-addon-system/lib/flock.js: Android/Linux in-process flock fallback.
patchFile('lib/node_modules/@deepseek-ai/node-addon-system/lib/flock.js', (src) => {
  if (src.includes('Android has no prebuilt addon')) return src;
  let out = src;
  out = replaceOnce(
    out,
    'flock.js platform guard',
    `if (platform !== 'linux' && platform !== 'darwin') {`,
    `if (platform !== 'linux' && platform !== 'android' && platform !== 'darwin') {`,
    `platform !== 'android'`
  ).text;
  out = replaceOnce(
    out,
    'flock.js fallback',
    `    const require = createRequire(import.meta.url);\n    const manifest = require.resolve(\`@deepseek-ai/node-addon-system-\${platform}-\${arch}/package.json\`);\n    binding = require(join(dirname(manifest), 'bin', filename));`,
    `    try {\n        const require = createRequire(import.meta.url);\n        const manifest = require.resolve(\`@deepseek-ai/node-addon-system-\${platform}-\${arch}/package.json\`);\n        binding = require(join(dirname(manifest), 'bin', filename));\n    } catch (error) {\n        if (platform !== 'linux' && platform !== 'android') throw error;\n        // Android has no prebuilt addon. The harness runs one engine process,\n        // so an in-process fd claim provides the same exclusion it needs.\n        const held = new Set();\n        binding = {\n            tryLock(fd, done) {\n                if (held.has(fd)) { done(-11); return; }\n                held.add(fd);\n                done(0);\n            }\n        };\n    }`
  ).text;
  return out;
});

// 7. dsh-web-frontend: restore kokona-bg.jpg, title, viewport, KokonaBridge shim & #kokona-bg.
const webDist = join(runtime, 'lib/node_modules/@deepseek-ai/dsh-web-frontend/dist');
const bgDst = join(webDist, 'assets/kokona-bg.jpg');
mkdirSync(dirname(bgDst), { recursive: true });
copyFileSync(bgSrc, bgDst);

const SHIM_BLOCK = `    <script>
      (function () {
        if (typeof KokonaBridge === "undefined" || window.__KOKONA_SHIM__) return;
        window.__KOKONA_SHIM__ = true;
        window.__KOKONA_PICK_CALLBACKS__ = {};
        window.__KOKONA_PICK_RESOLVE__ = function (id, path, err) {
          var c = window.__KOKONA_PICK_CALLBACKS__[id];
          if (!c) return;
          delete window.__KOKONA_PICK_CALLBACKS__[id];
          if (err) c.reject(new Error(err));
          else if (path) c.resolve(path);
          else c.resolve(null);
        };
        document.addEventListener("click", function (event) {
          var anchor = event.target && event.target.closest ? event.target.closest("a[download]") : null;
          if (!anchor) return;
          var href = anchor.getAttribute("href") || "";
          if (!(href.indexOf("blob:") === 0 || href.indexOf("http") === 0)) return;
          var name = anchor.getAttribute("download") || "download";
          event.preventDefault();
          event.stopPropagation();
          fetch(href).then(function (response) { return response.blob(); }).then(function (blob) {
            var reader = new FileReader();
            reader.onload = function () {
              try {
                var text = String(reader.result);
                KokonaBridge.saveBase64(name, blob.type || "application/octet-stream", text.slice(text.indexOf(",") + 1));
              } catch (error) { }
            };
            reader.readAsDataURL(blob);
          }).catch(function () { });
        }, true);
        window.__DSH_DIRECTORY_PICKER__ = {
          pick: function () {
            return new Promise(function (resolve, reject) {
              var id = "k" + Date.now() + "_" + Math.floor(Math.random() * 1000000);
              window.__KOKONA_PICK_CALLBACKS__[id] = { resolve: resolve, reject: reject };
              try { KokonaBridge.pickDirectory(id); }
              catch (e) { delete window.__KOKONA_PICK_CALLBACKS__[id]; reject(e); }
            });
          }
        };
      })();
    </script>`;

const BG_STYLE = `    <style>
      #kokona-bg {
        position: fixed;
        inset: 0;
        z-index: 1;
        pointer-events: none;
        background: url("./assets/kokona-bg.jpg") center top / cover no-repeat;
        opacity: 0.22;
      }
    </style>`;

patchFile('lib/node_modules/@deepseek-ai/dsh-web-frontend/dist/index.html', (src) => {
  let out = src;
  if (!out.includes('interactive-widget=resizes-content')) {
    out = replaceOnce(
      out,
      'dsh-web-frontend viewport',
      '<meta name="viewport" content="width=device-width, initial-scale=1" />',
      '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />'
    ).text;
  }
  if (!out.includes('<title>KokonaHarness</title>')) {
    out = replaceOnce(
      out,
      'dsh-web-frontend title',
      '<title>DeepSeek Harness</title>',
      '<title>KokonaHarness</title>'
    ).text;
  }
  if (!out.includes('__KOKONA_SHIM__')) {
    out = replaceOnce(
      out,
      'dsh-web-frontend shim',
      '<title>KokonaHarness</title>',
      `<title>KokonaHarness</title>\n${SHIM_BLOCK}`
    ).text;
  }
  if (!out.includes('#kokona-bg')) {
    out = replaceOnce(
      out,
      'dsh-web-frontend bg style',
      '  </head>',
      `${BG_STYLE}\n  </head>`
    ).text;
  }
  if (!out.includes('id="kokona-bg"')) {
    out = replaceOnce(
      out,
      'dsh-web-frontend bg div',
      '<div id="root"></div>',
      '<div id="root"></div>\n    <div id="kokona-bg" aria-hidden="true"></div>'
    ).text;
  }
  return out;
});
