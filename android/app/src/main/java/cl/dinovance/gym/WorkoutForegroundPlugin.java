package cl.dinovance.gym;

import android.content.Context;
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

    @PluginMethod
    public void show(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(ctx, WorkoutForegroundService.class).setAction(WorkoutForegroundService.ACTION_SHOW);
        intent.putExtra(WorkoutForegroundService.EXTRA_PHASE, call.getString("phase", "other"));
        intent.putExtra(WorkoutForegroundService.EXTRA_TITLE, call.getString("title", ""));
        Double endsAt = call.getDouble("restEndsAt", 0d);
        intent.putExtra(WorkoutForegroundService.EXTRA_REST_ENDS_AT, endsAt == null ? 0L : endsAt.longValue());
        try {
            ContextCompat.startForegroundService(ctx, intent);
            call.resolve(result(true));
        } catch (RuntimeException e) {
            call.resolve(result(false));
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context ctx = getContext();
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
