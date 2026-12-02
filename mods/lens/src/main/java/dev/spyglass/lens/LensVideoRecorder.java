package dev.spyglass.lens;

import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Streams raw RGBA frames directly from Minecraft's framebuffer into an ffmpeg subprocess
 * over stdin — avoiding per-frame PNG encoding, Base64, and WebSocket overhead so Spyglass
 * can record true 30–60 FPS clips and high-frame-count 1080p shader flythroughs cleanly.
 */
public final class LensVideoRecorder {
    private static final byte[] POISON_PILL = new byte[0];

    public record FinishStats(
            String outputPath,
            String format,
            int frameCount,
            int fps,
            int width,
            int height,
            long sizeBytes,
            long elapsedMs
    ) {}

    private final Path outputPath;
    private final String format;
    private final int width;
    private final int height;
    private final int fps;
    private final long startedAtMs;
    private final Process process;
    private final BlockingQueue<byte[]> queue = new ArrayBlockingQueue<>(8);
    private final AtomicInteger submittedFrames = new AtomicInteger(0);
    private final AtomicBoolean closed = new AtomicBoolean(false);
    private final AtomicReference<Throwable> writerError = new AtomicReference<>();
    private final StringBuilder stderrTail = new StringBuilder();
    private final Thread writerThread;
    private final Thread stderrThread;

    public LensVideoRecorder(
            Path outputPath,
            String format,
            int width,
            int height,
            int fps,
            Integer maxWidth,
            String ffmpegExe
    ) throws IOException {
        this.outputPath = outputPath.toAbsolutePath().normalize();
        this.format = format != null ? format.toLowerCase(Locale.ROOT) : "mp4";
        this.width = width;
        this.height = height;
        this.fps = Math.max(1, Math.min(60, fps));
        this.startedAtMs = System.currentTimeMillis();

        Path parent = this.outputPath.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }

        String exe = (ffmpegExe != null && !ffmpegExe.isBlank()) ? ffmpegExe : "ffmpeg";
        String scaleFilter = (maxWidth != null && maxWidth > 0 && maxWidth < width)
                ? "scale='min(" + maxWidth + ",iw)':-2:flags=lanczos"
                : "scale=trunc(iw/2)*2:trunc(ih/2)*2";

        List<String> cmd = new ArrayList<>();
        cmd.add(exe);
        cmd.add("-y");
        cmd.add("-hide_banner");
        cmd.add("-loglevel");
        cmd.add("warning");
        cmd.add("-f");
        cmd.add("rawvideo");
        cmd.add("-pixel_format");
        cmd.add("rgba");
        cmd.add("-video_size");
        cmd.add(width + "x" + height);
        cmd.add("-framerate");
        cmd.add(String.valueOf(this.fps));
        cmd.add("-i");
        cmd.add("pipe:0");

        if ("webp".equals(this.format)) {
            cmd.add("-vf");
            cmd.add(scaleFilter);
            cmd.add("-c:v");
            cmd.add("libwebp");
            cmd.add("-lossless");
            cmd.add("0");
            cmd.add("-quality");
            cmd.add("85");
            cmd.add("-loop");
            cmd.add("0");
        } else if ("gif".equals(this.format)) {
            cmd.add("-vf");
            cmd.add(scaleFilter + ",split[s0][s1];[s0]palettegen=max_colors=256:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3");
            cmd.add("-loop");
            cmd.add("0");
        } else {
            cmd.add("-vf");
            cmd.add(scaleFilter);
            cmd.add("-c:v");
            cmd.add("libx264");
            cmd.add("-preset");
            cmd.add("fast");
            cmd.add("-pix_fmt");
            cmd.add("yuv420p");
            cmd.add("-crf");
            cmd.add("18");
            cmd.add("-movflags");
            cmd.add("+faststart");
        }
        cmd.add(this.outputPath.toString());

        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.redirectErrorStream(false);
        this.process = pb.start();

        this.stderrThread = new Thread(() -> {
            try (BufferedReader br = new BufferedReader(
                    new InputStreamReader(process.getErrorStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = br.readLine()) != null) {
                    synchronized (stderrTail) {
                        if (stderrTail.length() > 4096) {
                            stderrTail.delete(0, stderrTail.length() - 2048);
                        }
                        stderrTail.append(line).append('\n');
                    }
                }
            } catch (IOException ignored) {
                // pipe closed on process exit
            }
        }, "spyglass-ffmpeg-stderr");
        this.stderrThread.setDaemon(true);
        this.stderrThread.start();

        this.writerThread = new Thread(() -> {
            try (OutputStream out = new BufferedOutputStream(process.getOutputStream(), 1 << 20)) {
                while (true) {
                    byte[] frame = queue.take();
                    if (frame == POISON_PILL) {
                        break;
                    }
                    out.write(frame);
                }
                out.flush();
            } catch (Throwable t) {
                writerError.compareAndSet(null, t);
            }
        }, "spyglass-ffmpeg-writer");
        this.writerThread.setDaemon(true);
        this.writerThread.start();
    }

    public int getWidth() {
        return width;
    }

    public int getHeight() {
        return height;
    }

    public int getFrameCount() {
        return submittedFrames.get();
    }

    /**
     * Converts Minecraft NativeImage packed ABGR pixels (0xAABBGGRR, where R is low byte)
     * into tightly packed raw RGBA bytes and queues them for ffmpeg stdin.
     */
    public void submitAbgrPixels(int[] abgr, int frameW, int frameH) throws IOException {
        if (closed.get()) {
            return;
        }
        Throwable err = writerError.get();
        if (err != null) {
            throw new IOException("ffmpeg writer failed: " + err.getMessage(), err);
        }
        if (frameW != this.width || frameH != this.height) {
            throw new IOException(
                    "Framebuffer resized mid-recording (" + frameW + "x" + frameH + " vs expected " + this.width + "x" + this.height + ")"
            );
        }
        int expectedLen = width * height;
        byte[] rgba = new byte[expectedLen * 4];
        int len = Math.min(expectedLen, abgr.length);
        for (int i = 0; i < len; i++) {
            int px = abgr[i];
            int off = i << 2;
            rgba[off] = (byte) (px & 0xFF);
            rgba[off + 1] = (byte) ((px >>> 8) & 0xFF);
            rgba[off + 2] = (byte) ((px >>> 16) & 0xFF);
            rgba[off + 3] = (byte) 0xFF;
        }
        try {
            if (!queue.offer(rgba, 10, TimeUnit.SECONDS)) {
                throw new IOException("Timed out waiting for ffmpeg frame queue");
            }
            submittedFrames.incrementAndGet();
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            throw new IOException("Interrupted queuing frame for ffmpeg", ie);
        }
    }

    public FinishStats finish() throws IOException {
        if (closed.compareAndSet(false, true)) {
            try {
                queue.put(POISON_PILL);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
            }
            try {
                writerThread.join(30_000L);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
            }
            try {
                boolean exited = process.waitFor(60, TimeUnit.SECONDS);
                if (!exited) {
                    process.destroyForcibly();
                    throw new IOException("ffmpeg timed out finalizing " + outputPath);
                }
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                process.destroyForcibly();
                throw new IOException("Interrupted waiting for ffmpeg", ie);
            }
            try {
                stderrThread.join(2_000L);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            int code = process.exitValue();
            if (code != 0) {
                String errText;
                synchronized (stderrTail) {
                    errText = stderrTail.toString().trim();
                }
                throw new IOException("ffmpeg exited with code " + code + (errText.isEmpty() ? "" : ": " + errText));
            }
            Throwable err = writerError.get();
            if (err != null) {
                throw new IOException("ffmpeg writer error: " + err.getMessage(), err);
            }
        }
        long size = Files.exists(outputPath) ? Files.size(outputPath) : 0L;
        return new FinishStats(
                outputPath.toString(),
                format,
                submittedFrames.get(),
                fps,
                width,
                height,
                size,
                System.currentTimeMillis() - startedAtMs
        );
    }

    public void abort() {
        if (closed.compareAndSet(false, true)) {
            queue.clear();
            queue.offer(POISON_PILL);
            process.destroyForcibly();
        }
    }
}
