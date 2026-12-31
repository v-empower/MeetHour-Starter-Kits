// Runs kit API calls off the main thread and hands the answer back on it. The tests swap both executors for direct
// ones, so a screen's whole flow runs synchronously.
package io.meethour.starterkit;

import android.os.Handler;
import android.os.Looper;

import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

public final class Async {
    private Async() {}

    public interface Call<T> {
        T run() throws Exception;
    }

    public interface Done<T> {
        void ok(T value);
    }

    public interface Failed {
        void error(Exception e);
    }

    private static Executor background = Executors.newCachedThreadPool();
    private static Executor main = new Executor() {
        private final Handler handler = new Handler(Looper.getMainLooper());

        @Override
        public void execute(Runnable r) {
            handler.post(r);
        }
    };

    /** Runs call in the background, then ok or failed on the main thread. */
    public static <T> void run(Call<T> call, Done<T> ok, Failed failed) {
        background.execute(() -> {
            T value;
            try {
                value = call.run();
            } catch (Exception e) {
                main.execute(() -> {
                    if (failed != null) failed.error(e);
                });
                return;
            }
            main.execute(() -> {
                if (ok != null) ok.ok(value);
            });
        });
    }

    /** On the main thread, later. */
    public static void post(Runnable r) {
        main.execute(r);
    }

    /** Tests: run everything at once on the calling thread. */
    public static void runDirectly() {
        background = Runnable::run;
        main = Runnable::run;
    }
}
