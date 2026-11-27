package com.akpuantaj.app;

import android.app.Application;
import android.os.Build;

import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;

/** Beklenmeyen hataları dosyaya yazar; bir sonraki açılışta ekranda gösterilir. */
public class App extends Application {
    static final String CRASH_FILE = "last_crash.txt";

    @Override
    public void onCreate() {
        super.onCreate();
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override
            public void uncaughtException(Thread t, Throwable e) {
                writeCrash(App.this, e, "uncaught in " + t.getName());
                if (prev != null) prev.uncaughtException(t, e);
            }
        });
    }

    static void writeCrash(android.content.Context ctx, Throwable e, String where) {
        try {
            StringWriter sw = new StringWriter();
            PrintWriter pw = new PrintWriter(sw);
            pw.println("AK Puantaj " + versionName(ctx) + " | Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ") | "
                    + Build.MANUFACTURER + " " + Build.MODEL);
            pw.println("Yer: " + where);
            if (e != null) e.printStackTrace(pw);
            pw.flush();
            FileOutputStream fo = new FileOutputStream(new File(ctx.getFilesDir(), CRASH_FILE));
            fo.write(sw.toString().getBytes("UTF-8"));
            fo.close();
        } catch (Throwable ignored) { }
    }

    static String versionName(android.content.Context ctx) {
        try { return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName; }
        catch (Throwable t) { return "?"; }
    }
}
