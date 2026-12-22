package cl.dinovance.gym;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Servicio en primer plano que mantiene viva la sesión mientras hay un entrenamiento en curso.
 *
 * - Notificación continua y silenciosa. En descanso usa el cronómetro nativo en cuenta regresiva
 *   (setWhen + setUsesChronometer + setChronometerCountDown): el sistema la actualiza sin JavaScript.
 * - Al llegar la hora de fin del descanso publica "Descanso terminado" en un canal de prioridad alta
 *   (sonido y vibración). El plazo lo mide el propio servicio con un Handler y un WakeLock parcial con
 *   tiempo límite: así no hace falta SCHEDULE_EXACT_ALARM / USE_EXACT_ALARM. El WakeLock solo existe
 *   durante el descanso y se suelta al dispararse, al cambiar el descanso o al detener.
 * - Privacidad: solo "Descanso" / "Entrenando" y un título corto. Nunca cargas ni datos de salud.
 * - Se detiene con ACTION_STOP, y si la tarea se elimina (onTaskRemoved) o el sistema lo destruye.
 *   START_NOT_STICKY: nunca revive solo.
 */
public class WorkoutForegroundService extends Service {

    static final String ACTION_SHOW = "cl.dinovance.gym.workout.SHOW";
    static final String ACTION_STOP = "cl.dinovance.gym.workout.STOP";
    static final String EXTRA_PHASE = "phase";
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_REST_ENDS_AT = "restEndsAt";
    static final String EXTRA_URL = "url";
    /** Marca del PendingIntent de la notificación: la app lo lee para volver al entrenamiento en curso. */
    static final String EXTRA_OPEN_WORKOUT = "cl.dinovance.gym.workout.OPEN";

    static final String CHANNEL_ONGOING = "dg_workout_ongoing";
    static final String CHANNEL_REST_DONE = "dg_rest_done";
    static final int ID_ONGOING = 4101;
    static final int ID_REST_DONE = 4102;

    static final int MAX_TITLE = 40;
    /** Un descanso nunca supera esto: protege el WakeLock de una hora de fin absurda. */
    static final long MAX_REST_MS = 15L * 60_000L;
    static final long ALERT_TIMEOUT_MS = 60_000L;
    /**
     * Sin ninguna actualización de la app durante este tiempo, el servicio se detiene solo: no deja
     * "Entrenando" eternamente. La app (JS) ya corta a los 30 min; esto es la red de seguridad si el
     * WebView estuviera dormido. Cada SHOW reinicia el plazo.
     */
    static final long IDLE_TIMEOUT_MS = 35L * 60_000L;

    /** Hay (o se pidió) un servicio en marcha. Permite que stop() no arranque uno solo para detenerlo. */
    static volatile boolean requested = false;
    /** La app está visible: el aviso de fin de descanso no suena si ya estás mirando la pantalla. */
    static volatile boolean appInForeground = true;

    /** Ruta de un entrenamiento (propia o de invitado) o vacío: nada más se acepta como destino. */
    static String sanitizeUrl(String raw) {
        if (raw == null) return "";
        return raw.matches("^/(invitado/)?entrenar/[A-Za-z0-9_-]{1,64}$") ? raw : "";
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock wakeLock;
    private Runnable restDone;
    private Runnable idleStop;
    private String title = "";
    private String url = "";

    /** Fase válida o "other". */
    static String sanitizePhase(String phase) {
        return "rest".equals(phase) || "exercise".equals(phase) ? phase : "other";
    }

    /** Título corto, sin saltos de línea, de hasta MAX_TITLE caracteres. */
    static String sanitizeTitle(String raw) {
        if (raw == null) return "";
        String t = raw.replaceAll("[\\r\\n\\t]+", " ").trim();
        return t.length() > MAX_TITLE ? t.substring(0, MAX_TITLE) : t;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // Android exige startForeground tras startForegroundService (si no: ForegroundServiceDidNotStartInTimeException),
        // incluso si lo siguiente es un stop o un intent nulo. Primero se cumple y luego se procesa.
        ensureChannels();
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            startInForeground(buildOngoing(false, 0L));
            shutdown();
            return START_NOT_STICKY;
        }
        String phase = sanitizePhase(intent.getStringExtra(EXTRA_PHASE));
        title = sanitizeTitle(intent.getStringExtra(EXTRA_TITLE));
        url = sanitizeUrl(intent.getStringExtra(EXTRA_URL));
        long restEndsAt = intent.getLongExtra(EXTRA_REST_ENDS_AT, 0L);
        long remaining = restEndsAt - System.currentTimeMillis();
        boolean resting = "rest".equals(phase) && remaining > 0 && remaining <= MAX_REST_MS;

        cancelPendingAlert();
        cancelRestDoneNotification();

        Notification notification = buildOngoing(resting, restEndsAt);
        startInForeground(notification);

        if (resting) scheduleRestDone(remaining);
        scheduleIdleStop();
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        shutdown();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        requested = false;
        cancelIdleStop();
        cancelPendingAlert();
        cancelRestDoneNotification();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startInForeground(Notification notification) {
        int type = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0;
        ServiceCompat.startForeground(this, ID_ONGOING, notification, type);
    }

    private PendingIntent contentIntent() {
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch == null) launch = new Intent();
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        // Al tocar la notificación la app vuelve al entrenamiento en curso, no al inicio.
        launch.putExtra(EXTRA_OPEN_WORKOUT, true);
        launch.putExtra(EXTRA_URL, url);
        return PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification buildOngoing(boolean resting, long restEndsAt) {
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ONGOING)
            .setSmallIcon(R.drawable.ic_stat_workout)
            .setContentIntent(contentIntent())
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion(resting, restEndsAt))
            .setPriority(NotificationCompat.PRIORITY_LOW);
        if (resting) {
            b.setContentTitle("Descanso")
                .setShowWhen(true)
                .setWhen(restEndsAt)
                .setUsesChronometer(true)
                .setChronometerCountDown(true);
            if (!title.isEmpty()) b.setContentText(title);
        } else {
            b.setContentTitle("Entrenando").setShowWhen(false);
            if (!title.isEmpty()) b.setContentText(title);
        }
        return b.build();
    }

    /**
     * Versión que se ve en la pantalla bloqueada: genérica, sin el nombre del ejercicio (puede ser un ejercicio
     * propio con datos de salud). Solo dice "Entrenando" o "Descanso" con la cuenta regresiva.
     */
    private Notification publicVersion(boolean resting, long restEndsAt) {
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ONGOING)
            .setSmallIcon(R.drawable.ic_stat_workout)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW);
        if (resting) {
            b.setContentTitle("Descanso")
                .setShowWhen(true)
                .setWhen(restEndsAt)
                .setUsesChronometer(true)
                .setChronometerCountDown(true);
        } else {
            b.setContentTitle("Entrenando").setShowWhen(false);
        }
        return b.build();
    }

    private void scheduleRestDone(long delayMs) {
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dinovance:rest");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire(delayMs + 10_000L);
        }
        restDone = () -> {
            // Con la app a la vista (volviste antes de que acabara) la propia pantalla avisa: sin notificación.
            if (!appInForeground) publishRestDone();
            // Vuelve a "Entrenando": el cronómetro ya llegó a cero.
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.notify(ID_ONGOING, buildOngoing(false, 0L));
            releaseWakeLock();
            restDone = null;
        };
        handler.postAtTime(restDone, SystemClock.uptimeMillis() + delayMs);
    }

    private void publishRestDone() {
        Notification n = new NotificationCompat.Builder(this, CHANNEL_REST_DONE)
            .setSmallIcon(R.drawable.ic_stat_workout)
            .setContentTitle("Descanso terminado")
            .setContentText(title.isEmpty() ? "Sigue con tu serie" : title)
            .setContentIntent(contentIntent())
            .setAutoCancel(true)
            .setTimeoutAfter(ALERT_TIMEOUT_MS)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(new NotificationCompat.Builder(this, CHANNEL_REST_DONE)
                .setSmallIcon(R.drawable.ic_stat_workout)
                .setContentTitle("Descanso terminado")
                .build())
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .build();
        try {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.notify(ID_REST_DONE, n);
        } catch (RuntimeException ignored) {
            // Sin permiso de notificaciones: nada que mostrar.
        }
    }

    private void cancelRestDoneNotification() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(ID_REST_DONE);
    }

    private void cancelPendingAlert() {
        if (restDone != null) {
            handler.removeCallbacks(restDone);
            restDone = null;
        }
        releaseWakeLock();
    }

    private void scheduleIdleStop() {
        cancelIdleStop();
        idleStop = this::shutdown;
        handler.postDelayed(idleStop, IDLE_TIMEOUT_MS);
    }

    private void cancelIdleStop() {
        if (idleStop != null) {
            handler.removeCallbacks(idleStop);
            idleStop = null;
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
    }

    private void shutdown() {
        requested = false;
        cancelIdleStop();
        cancelPendingAlert();
        cancelRestDoneNotification();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void ensureChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ongoing = new NotificationChannel(CHANNEL_ONGOING, "Entrenamiento en curso", NotificationManager.IMPORTANCE_LOW);
        ongoing.setDescription("Muestra que hay un entrenamiento activo y el tiempo de descanso.");
        ongoing.setSound(null, null);
        ongoing.enableVibration(false);
        ongoing.setShowBadge(false);
        ongoing.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        nm.createNotificationChannel(ongoing);

        NotificationChannel done = new NotificationChannel(CHANNEL_REST_DONE, "Fin del descanso", NotificationManager.IMPORTANCE_HIGH);
        done.setDescription("Avisa con sonido y vibración cuando termina el descanso.");
        done.enableVibration(true);
        done.setShowBadge(false);
        done.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        nm.createNotificationChannel(done);
    }
}
