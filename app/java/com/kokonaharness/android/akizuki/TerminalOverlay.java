package com.kokonaharness.android.akizuki;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.File;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.Charset;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * A compact terminal sheet implemented entirely on the Android side.
 *
 * It keeps one long-lived bash process from the bundled runtime, so shell state
 * (cwd, exports, aliases) survives between commands, and streams stdout/stderr
 * into a monospace view. The prompt and the input box live inside the same
 * scrolling console as the output, so it behaves like a real terminal instead
 * of a text box bolted below a log viewer. The sheet is dismissed by a left
 * swipe or the back key. Nothing in the dsh front-end is modified.
 */
final class TerminalOverlay {

    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final String PREFS = "kha_terminal";
    private static final String KEY_HISTORY = "history";
    private static final String KEY_SEEN = "seen";
    private static final String KEY_LAST_OPEN = "last_open";
    private static final int MAX_HISTORY = 200;

    private final Context context;
    private final FrameLayout host;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final View sheet;
    private final TextView output;
    private final ScrollView scroller;
    private final EditText input;

    private final List<String> history = new ArrayList<String>();
    private int historyCursor = -1;

    private Process process;
    private BufferedWriter writer;
    private Thread reader;
    private boolean shown;

    TerminalOverlay(Context context, FrameLayout host) {
        this.context = context;
        this.host = host;

        LinearLayout panel = new LinearLayout(context);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setBackgroundColor(0xfff7f8fa);

        LinearLayout bar = new LinearLayout(context);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(0xff232833);
        bar.setPadding(dp(16), dp(10), dp(8), dp(10));

        TextView title = new TextView(context);
        title.setText("KHA 终端");
        title.setTextColor(0xfff2f4f8);
        title.setTextSize(15f);
        title.setLayoutParams(new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        bar.addView(title);

        Button clear = new Button(context);
        clear.setText("清屏");
        clear.setTextSize(12f);
        clear.setTextColor(0xfff2f4f8);
        clear.setBackgroundColor(Color.TRANSPARENT);
        clear.setPadding(dp(6), 0, dp(6), 0);
        bar.addView(clear);
        clear.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                output.setText("");
            }
        });

        TextView hint = new TextView(context);
        hint.setText("回车执行 · 上下键历史 · 左滑退出");
        hint.setTextColor(0xff9aa4b8);
        hint.setTextSize(11f);
        bar.addView(hint);

        Button close = new Button(context);
        close.setText("×");
        close.setTextSize(18f);
        close.setTextColor(0xfff2f4f8);
        close.setBackgroundColor(Color.TRANSPARENT);
        close.setPadding(dp(8), 0, dp(8), 0);
        bar.addView(close);
        close.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                hide();
            }
        });
        panel.addView(bar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));

        // One console surface: the output and the input line share the same
        // background, padding and monospace font, so the caret reads as the
        // last line of the terminal rather than a separate form below it.
        LinearLayout console = new LinearLayout(context);
        console.setOrientation(LinearLayout.VERTICAL);
        console.setBackgroundColor(0xff141821);
        console.setPadding(dp(12), dp(10), dp(12), dp(10));

        output = new TextView(context);
        // Selectable for copying logs. Do NOT make it focusable in touch mode:
        // that steals focus from the input and silently swallows every command
        // after the first one on several ROMs.
        output.setTextIsSelectable(true);
        output.setTypeface(Typeface.MONOSPACE);
        output.setTextSize(12f);
        output.setTextColor(0xffe8ecf4);
        console.addView(output, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));

        LinearLayout inputLine = new LinearLayout(context);
        inputLine.setOrientation(LinearLayout.HORIZONTAL);
        inputLine.setGravity(Gravity.CENTER_VERTICAL);

        TextView prompt = new TextView(context);
        prompt.setText("> ");
        prompt.setTypeface(Typeface.MONOSPACE);
        prompt.setTextSize(13f);
        prompt.setTextColor(0xff7ee787);
        inputLine.addView(prompt, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));

        input = new EditText(context);
        input.setBackgroundResource(0);
        input.setSingleLine(true);
        input.setImeOptions(EditorInfo.IME_ACTION_SEND);
        input.setTypeface(Typeface.MONOSPACE);
        input.setTextSize(13f);
        input.setTextColor(0xfff2f4f8);
        input.setHintTextColor(0xff6b7486);
        input.setHint("输入命令…");
        input.setPadding(dp(2), dp(2), dp(2), dp(2));
        inputLine.addView(input, new LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        console.addView(inputLine, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));

        scroller = new ScrollView(context);
        scroller.setBackgroundColor(0xff141821);
        scroller.addView(console, new ScrollView.LayoutParams(
                ScrollView.LayoutParams.MATCH_PARENT,
                ScrollView.LayoutParams.WRAP_CONTENT));
        panel.addView(scroller, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        input.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override
            public boolean onEditorAction(TextView v, int actionId, KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_SEND
                        || actionId == EditorInfo.IME_ACTION_DONE
                        || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER
                        && event.getAction() == KeyEvent.ACTION_DOWN)) {
                    submit();
                    return true;
                }
                return false;
            }
        });
        input.setOnKeyListener(new View.OnKeyListener() {
            @Override
            public boolean onKey(View v, int keyCode, KeyEvent event) {
                if (event.getAction() != KeyEvent.ACTION_DOWN) return false;
                if (keyCode == KeyEvent.KEYCODE_DPAD_UP) {
                    historyPrev();
                    return true;
                }
                if (keyCode == KeyEvent.KEYCODE_DPAD_DOWN) {
                    historyNext();
                    return true;
                }
                return false;
            }
        });
        input.setOnFocusChangeListener(new View.OnFocusChangeListener() {
            @Override
            public void onFocusChange(View v, boolean hasFocus) {
                if (hasFocus) scrollEnd();
            }
        });
        // Tapping anywhere on the console puts the caret back where it belongs.
        output.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                input.requestFocus();
            }
        });

        GradientDrawable shape = new GradientDrawable();
        shape.setColor(0xfff7f8fa);
        // Full-screen layer: no corner radius, otherwise the top corners of a
        // screen-filling sheet leave two wedges of the page behind it.
        shape.setCornerRadius(0);
        panel.setBackground(shape);

        sheet = panel;
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT, Gravity.BOTTOM);
        lp.topMargin = 0;
        sheet.setVisibility(View.GONE);
        host.addView(sheet, lp);

        sheet.setOnTouchListener(new View.OnTouchListener() {
            private float x0;
            private float y0;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (event.getAction() == MotionEvent.ACTION_DOWN) {
                    x0 = event.getX();
                    y0 = event.getY();
                    return false;
                }
                if (event.getAction() == MotionEvent.ACTION_UP) {
                    float dx = event.getX() - x0;
                    float dy = event.getY() - y0;
                    if (dx < -dp(70) && Math.abs(dy) < dp(60)) {
                        hide();
                        return true;
                    }
                }
                return false;
            }
        });
    }

    boolean isShown() {
        return shown;
    }

    void show() {
        if (shown) return;
        shown = true;
        sheet.setVisibility(View.VISIBLE);
        output.setText("");
        loadHistory();
        historyCursor = -1;
        input.setText("");
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        boolean seen = prefs.getBoolean(KEY_SEEN, false);
        long last = prefs.getLong(KEY_LAST_OPEN, 0L);
        if (!seen) {
            append("[KHA 终端] 已连接内置运行时（bionic 原生）。\n"
                    + "回车执行 · 上下键翻历史 · 左滑或返回键退出。\n"
                    + "可直接运行 dsh、python3、git、pnpm 等内置工具。\n\n");
            prefs.edit().putBoolean(KEY_SEEN, true).apply();
        } else if (last > 0L) {
            String when = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.getDefault())
                    .format(new Date(last));
            append("[KHA 终端] 上次进入：" + when + "。\n\n");
        }
        prefs.edit().putLong(KEY_LAST_OPEN, System.currentTimeMillis()).apply();
        startShell();
        ui.post(new Runnable() {
            @Override
            public void run() {
                input.requestFocus();
            }
        });
    }

    void hide() {
        if (!shown) return;
        shown = false;
        sheet.setVisibility(View.GONE);
        if (writer != null) {
            try {
                writer.close();
            } catch (Exception ignored) {
            }
            writer = null;
        }
        if (process != null) {
            process.destroy();
            process = null;
        }
        if (reader != null) {
            reader.interrupt();
            reader = null;
        }
    }

    private void startShell() {
        try {
            File runtime = RuntimeInstaller.runtimeDir(context);
            String rt = runtime.getAbsolutePath();
            File home = new File(context.getFilesDir(), "home");
            File tmp = new File(context.getCacheDir(), "tmp");
            if (!home.isDirectory()) home.mkdirs();
            if (!tmp.isDirectory()) tmp.mkdirs();

            ProcessBuilder builder = new ProcessBuilder(
                    rt + "/bin/bash", "--noprofile", "--norc");
            Map<String, String> env = builder.environment();
            env.put("HOME", home.getAbsolutePath());
            env.put("DSH_HOME", new File(home, ".dsh").getAbsolutePath());
            env.put("PREFIX", rt);
            env.put("KOKONA_RUNTIME", rt);
            env.put("TERMUX__PREFIX", rt);
            env.put("PATH", rt + "/bin:/system/bin:/system/xbin");
            env.put("LD_LIBRARY_PATH", rt + "/lib");
            env.put("TMPDIR", tmp.getAbsolutePath());
            env.put("TERM", "dumb");
            env.put("LANG", "en_US.UTF-8");
            env.put("LC_ALL", "en_US.UTF-8");
            env.put("SHELL", rt + "/bin/bash");
            env.put("SSL_CERT_FILE", rt + "/etc/tls/cert.pem");
            // git's compiled-in trust anchor is a Termux path that does not
            // exist here; without this, HTTPS remotes fail in the terminal too.
            env.put("GIT_SSL_CAINFO", rt + "/etc/tls/cert.pem");
            env.put("OPENSSL_CONF", rt + "/etc/tls/openssl.cnf");
            env.put("SSL_CERT_DIR", rt + "/etc/tls");
            env.put("npm_config_registry", "https://registry.npmmirror.com");
            builder.directory(home);
            builder.redirectErrorStream(true);
            process = builder.start();
            writer = new BufferedWriter(new OutputStreamWriter(
                    process.getOutputStream(), UTF8));

            final Process current = process;
            reader = new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        BufferedReader in = new BufferedReader(
                                new InputStreamReader(current.getInputStream(), UTF8));
                        String line;
                        while (!Thread.currentThread().isInterrupted()
                                && (line = in.readLine()) != null) {
                            append(line + "\n");
                        }
                    } catch (Exception ignored) {
                    }
                }
            }, "kha-terminal-reader");
            reader.setDaemon(true);
            reader.start();
        } catch (Exception error) {
            append("终端启动失败：" + error.getMessage() + "\n");
        }
    }

    private void historyPrev() {
        if (history.isEmpty()) return;
        if (historyCursor < 0) historyCursor = history.size();
        historyCursor--;
        if (historyCursor < 0) historyCursor = 0;
        input.setText(history.get(historyCursor));
        input.setSelection(input.length());
    }

    private void historyNext() {
        if (history.isEmpty() || historyCursor < 0) return;
        historyCursor++;
        if (historyCursor >= history.size()) {
            historyCursor = -1;
            input.setText("");
        } else {
            input.setText(history.get(historyCursor));
            input.setSelection(input.length());
        }
    }

    private void submit() {
        String command = input.getText().toString().trim();
        input.setText("");
        if (command.length() == 0) return;
        if (history.isEmpty() || !command.equals(history.get(history.size() - 1))) {
            history.add(command);
            if (history.size() > MAX_HISTORY) history.remove(0);
            saveHistory();
        }
        historyCursor = -1;
        // Echo into the console, exactly like a real shell prompt does.
        append("> " + command + "\n");
        if ("exit".equals(command) || "quit".equals(command)) {
            hide();
            return;
        }
        send(command + "\n");
    }

    private void send(String text) {
        BufferedWriter target = writer;
        if (target == null) return;
        try {
            target.write(text);
            target.flush();
        } catch (Exception error) {
            append("[写入失败] " + error.getMessage() + "\n");
        }
    }

    private void append(final String text) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                output.append(text);
                scrollEnd();
            }
        });
    }

    private void scrollEnd() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                scroller.fullScroll(View.FOCUS_DOWN);
            }
        });
    }

    private void loadHistory() {
        history.clear();
        String raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(KEY_HISTORY, "");
        if (raw == null || raw.isEmpty()) return;
        for (String line : raw.split("\n")) {
            if (!line.isEmpty()) history.add(line);
        }
    }

    private void saveHistory() {
        StringBuilder raw = new StringBuilder();
        for (String entry : history) raw.append(entry).append('\n');
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(KEY_HISTORY, raw.toString()).apply();
    }

    private int dp(float value) {
        return (int) (value * context.getResources().getDisplayMetrics().density + 0.5f);
    }
}
