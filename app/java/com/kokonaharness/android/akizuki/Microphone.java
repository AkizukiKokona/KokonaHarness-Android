package com.kokonaharness.android.akizuki;

import android.app.AlertDialog;
import android.media.MediaRecorder;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import java.io.File;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** All recorder and dialog state belongs to the foreground activity's UI thread. */
final class Microphone {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaRecorder recorder;
    private AlertDialog dialog;
    private File target, pending;
    private final Runnable timer = () -> finish(true);

    String request(MainActivity activity, int seconds, boolean stop) throws Exception {
        FutureTask<String> task = new FutureTask<>(() -> {
            if (stop) {
                if (recorder == null) throw new IllegalStateException("当前没有录音");
                File saved = finish(true);
                if (saved == null) throw new IOException("录音未保存");
                return result(saved, false).toString();
            }
            if (!activity.recordingAllowed || activity.isFinishing())
                throw new IllegalStateException("请保持 KHA 在前台");
            if (recorder != null) throw new IllegalStateException("正在录音");
            File dir = new File(activity.getFilesDir(), "home/Documents/Recordings");
            if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException("无法创建录音目录");
            target = new File(dir, UUID.randomUUID() + ".m4a");
            pending = File.createTempFile(".recording-", ".tmp", activity.getCacheDir());
            try {
                recorder = new MediaRecorder();
                recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
                recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
                recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
                recorder.setOutputFile(pending.getAbsolutePath());
                recorder.setOnErrorListener((source, what, extra) -> {
                    if (source == recorder) finish(false);
                });
                recorder.prepare();
                recorder.start();
                dialog = new AlertDialog.Builder(activity)
                        .setTitle("正在使用麦克风")
                        .setMessage((seconds == 0 ? "手动停止" : seconds + " 秒后自动停止")
                                + "，离开前台将停止并保存。\n" + target)
                        .setPositiveButton("停止并保存", (d, w) -> finish(true))
                        .setNegativeButton("丢弃", (d, w) -> finish(false))
                        .setCancelable(false).show();
                if (seconds > 0) handler.postDelayed(timer, seconds * 1000L);
                return result(target, true).put("seconds", seconds).toString();
            } catch (Exception e) {
                finish(false);
                throw e;
            }
        });
        handler.post(task);
        try {
            return task.get(15, TimeUnit.SECONDS);
        } finally {
            task.cancel(false);
        }
    }

    private JSONObject result(File file, boolean active) throws Exception {
        return new JSONObject().put("ok", true).put("recording", active)
                .put("path", file.getAbsolutePath()).put("mimeType", "audio/mp4");
    }

    void pause() {
        if (recorder != null) finish(true);
    }

    private File finish(boolean save) {
        handler.removeCallbacks(timer);
        MediaRecorder current = recorder;
        recorder = null;
        boolean saved = false;
        try {
            if (current != null) {
                current.stop();
                saved = save && pending.length() > 0 && pending.renameTo(target);
            }
        } catch (RuntimeException ignored) {
            // Android rejects stop() if no valid audio frames have arrived yet.
        } finally {
            if (current != null) current.release();
            if (!saved) pending.delete();
            if (dialog != null) {
                Toast.makeText(dialog.getContext(), saved ? "已保存到 " + target : "录音未保存",
                        Toast.LENGTH_LONG).show();
                dialog.dismiss();
                dialog = null;
            }
        }
        return saved ? target : null;
    }
}
