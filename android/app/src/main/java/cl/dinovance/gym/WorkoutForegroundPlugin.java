package cl.dinovance.gym;

import android.content.Context;
import android.app.NotificationManager;
import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Puente JS del servicio en primer plano del entrenamiento. Solo dos métodos:
 * show({ phase, title, restEndsAt }) y stop(). Nunca rechaza por falta de soporte: si el sistema no
 * deja iniciar el servicio (p. ej. app en segundo plano) responde ok=false y la app sigue sin él.
 * El permiso de notificaciones se pide desde JS con @capacitor/local-notifications.
 */
@CapacitorPlugin(name = "WorkoutForeground")
public class WorkoutForegroundPlugin extends Plugin {

    /** Se tocó la notificación y la app aún no lo ha leído. */
    private boolean openRequested = false;
    private String openUrl = "";

    @Override
    public void load() {
        WorkoutForegroundService.appInForeground = true;
        if (getActivity() != null) readOpenRequest(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        readOpenRequest(intent);
    }

    @Override
    protected void handleOnResume() {
        WorkoutForegroundService.appInForeground = true;
        // Ya estás en la app: el aviso de fin de descanso que quedó en la barra sobra.
        try {
            NotificationManager nm = getContext().getSystemService(NotificationManager.class);
            if (nm != null) nm.cancel(WorkoutForegroundService.ID_REST_DONE);
        } catch (RuntimeException ignored) {
            // Nada que cancelar.
        }
    }

    @Override
    protected void handleOnPause() {
        WorkoutForegroundService.appInForeground = false;
    }

    private void readOpenRequest(Intent intent) {
        if (intent == null || !intent.getBooleanExtra(WorkoutForegroundService.EXTRA_OPEN_WORKOUT, false)) return;
        openRequested = true;
        openUrl = WorkoutForegroundService.sanitizeUrl(intent.getStringExtra(WorkoutForegroundService.EXTRA_URL));
        // Se consume: un reinicio posterior de la actividad no vuelve a leer la misma notificación.
        intent.removeExtra(WorkoutForegroundService.EXTRA_OPEN_WORKOUT);
    }

    /** ¿Se llegó tocando la notificación? Devuelve { open, url } una sola vez. */
    @PluginMethod
    public void consumeOpenRequest(PluginCall call) {
        com.getcapacitor.JSObject o = new com.getcapacitor.JSObject();
        o.put("open", openRequested);
        o.put("url", openUrl);
        openRequested = false;
        openUrl = "";
        call.resolve(o);
    }

    @PluginMethod
    public void show(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(ctx, WorkoutForegroundService.class).setAction(WorkoutForegroundService.ACTION_SHOW);
        intent.putExtra(WorkoutForegroundService.EXTRA_PHASE, call.getString("phase", "other"));
        intent.putExtra(WorkoutForegroundService.EXTRA_TITLE, call.getString("title", ""));
        intent.putExtra(WorkoutForegroundService.EXTRA_URL, call.getString("url", ""));
        Double endsAt = call.getDouble("restEndsAt", 0d);
        intent.putExtra(WorkoutForegroundService.EXTRA_REST_ENDS_AT, endsAt == null ? 0L : endsAt.longValue());
        try {
            WorkoutForegroundService.requested = true;
            ContextCompat.startForegroundService(ctx, intent);
            call.resolve(result(true));
        } catch (RuntimeException e) {
            WorkoutForegroundService.requested = false;
            call.resolve(result(false));
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context ctx = getContext();
        // Sin servicio en marcha no se arranca uno solo para detenerlo (evitaría una notificación fugaz).
        if (!WorkoutForegroundService.requested) {
            call.resolve(result(true));
            return;
        }
        try {
            // ACTION_STOP por startForegroundService: si llega justo tras un show (servicio aún sin arrancar),
            // el servicio cumple startForeground antes de detenerse y no hay ForegroundServiceDidNotStartInTime.
            ContextCompat.startForegroundService(
                ctx,
                new Intent(ctx, WorkoutForegroundService.class).setAction(WorkoutForegroundService.ACTION_STOP)
            );
        } catch (RuntimeException e) {
            // App en segundo plano (no se puede iniciar): se detiene directamente.
            try {
                ctx.stopService(new Intent(ctx, WorkoutForegroundService.class));
            } catch (RuntimeException ignored) {
                // Nada que detener.
            }
        }
        call.resolve(result(true));
    }

    private static com.getcapacitor.JSObject result(boolean ok) {
        com.getcapacitor.JSObject o = new com.getcapacitor.JSObject();
        o.put("ok", ok);
        return o;
    }
}
