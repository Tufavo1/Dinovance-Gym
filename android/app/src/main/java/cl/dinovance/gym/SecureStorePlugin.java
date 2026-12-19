package cl.dinovance.gym;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.InvalidAlgorithmParameterException;
import java.security.InvalidKeyException;
import java.security.KeyStore;
import java.security.UnrecoverableKeyException;
import javax.crypto.BadPaddingException;
import javax.crypto.Cipher;
import javax.crypto.IllegalBlockSizeException;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Almacén cifrado para la sesión de Supabase (solo get/set/remove).
 *
 * - AES-256/GCM/NoPadding con una clave NO exportable del AndroidKeyStore (alias propio). No exige
 *   autenticación del usuario ni teléfono desbloqueado: el refresco del token debe poder ocurrir en
 *   segundo plano.
 * - IV aleatorio por escritura (lo genera el Keystore), guardado junto al texto cifrado: "iv:cifrado"
 *   en Base64. El AAD de cada entrada es "<alias>:<clave>": una entrada copiada bajo otra clave no descifra.
 *   (Las entradas cifradas con el AAD anterior, solo el alias, fallan al descifrar, se borran y la persona
 *   inicia sesión una vez más.)
 * - SharedPreferences privadas, excluidas de copias de seguridad (ver res/xml/*rules.xml).
 * - Solo claves con prefijo "sb-" y valores de hasta 16 KB.
 * - Si el descifrado falla de forma DEFINITIVA (etiqueta GCM inválida, datos corruptos o con formato
 *   inesperado, clave perdida o invalidada) se borra la entrada y se devuelve null: la app pide iniciar
 *   sesión de nuevo. Si el fallo es TRANSITORIO (KeyStoreException, ProviderException, etc.) se rechaza la
 *   llamada SIN borrar nada: la entrada sigue intacta y la lectura se reintenta más tarde.
 *   Nunca se registran valores ni mensajes de excepción.
 */
@CapacitorPlugin(name = "SecureStore")
public class SecureStorePlugin extends Plugin {

    static final String KEY_ALIAS = "dinovance_secure_store_v1";
    static final String PREFS_NAME = "dinovance_secure_store";
    static final String KEY_PREFIX = "sb-";
    static final int MAX_VALUE_BYTES = 16 * 1024;
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;

    private final Object lock = new Object();

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private static boolean validKey(String key) {
        return key != null && key.startsWith(KEY_PREFIX) && key.length() <= 256;
    }

    private static SecretKey loadKey(boolean create) throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            java.security.Key key = ks.getKey(KEY_ALIAS, null);
            if (key instanceof SecretKey) return (SecretKey) key;
        }
        if (!create) return null;
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        gen.init(
            new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        );
        return gen.generateKey();
    }

    private static void deleteKey() {
        try {
            KeyStore ks = KeyStore.getInstance(KEYSTORE);
            ks.load(null);
            if (ks.containsAlias(KEY_ALIAS)) ks.deleteEntry(KEY_ALIAS);
        } catch (Exception ignored) {
            // nada más que hacer
        }
    }

    private static byte[] aad(String key) {
        return (KEY_ALIAS + ":" + key).getBytes(StandardCharsets.UTF_8);
    }

    /** Fallos que significan "esta clave ya no sirve": solo entonces se destruye y regenera. */
    private static boolean keyLost(Exception e) {
        return e instanceof KeyPermanentlyInvalidatedException
            || e instanceof UnrecoverableKeyException
            || e instanceof InvalidKeyException;
    }

    /**
     * ¿El fallo de descifrado es definitivo (la entrada ya no se podrá leer nunca) y por tanto se borra?
     * Definitivos: etiqueta GCM inválida o datos alterados (AEADBadTagException es BadPaddingException),
     * longitud inválida, IV o Base64 con formato inesperado, entrada sin clave (clave perdida) y clave
     * invalidada. Todo lo demás (KeyStoreException, ProviderException, IOException del Keystore...) se
     * considera transitorio y no borra la sesión.
     */
    static boolean definitiveDecryptFailure(Exception e) {
        return e instanceof BadPaddingException
            || e instanceof IllegalBlockSizeException
            || e instanceof InvalidAlgorithmParameterException
            || e instanceof IllegalArgumentException
            || e instanceof IllegalStateException
            || keyLost(e);
    }

    private static String encrypt(String key, String plain) throws Exception {
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, loadKey(true));
        cipher.updateAAD(aad(key));
        byte[] ct = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
    }

    private static String decrypt(String key, String stored) throws Exception {
        int sep = stored.indexOf(':');
        if (sep <= 0) throw new IllegalArgumentException();
        byte[] iv = Base64.decode(stored.substring(0, sep), Base64.NO_WRAP);
        byte[] ct = Base64.decode(stored.substring(sep + 1), Base64.NO_WRAP);
        SecretKey secret = loadKey(false);
        if (secret == null) throw new IllegalStateException();
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, secret, new GCMParameterSpec(GCM_TAG_BITS, iv));
        cipher.updateAAD(aad(key));
        return new String(cipher.doFinal(ct), StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void getItem(PluginCall call) {
        String key = call.getString("key");
        if (!validKey(key)) {
            call.reject("Clave no permitida");
            return;
        }
        JSObject ret = new JSObject();
        synchronized (lock) {
            String stored = prefs().getString(key, null);
            String value = null;
            if (stored != null) {
                try {
                    value = decrypt(key, stored);
                } catch (Exception e) {
                    if (!definitiveDecryptFailure(e)) {
                        // Fallo transitorio del Keystore: no se borra nada, la lectura se reintentará.
                        call.reject("No se pudo leer el almacén seguro");
                        return;
                    }
                    // Clave perdida/invalidada o datos corruptos: se borra la entrada (sin bucle ni crash).
                    prefs().edit().remove(key).apply();
                    if (keyLost(e)) deleteKey();
                    value = null;
                }
            }
            ret.put("value", value == null ? JSObject.NULL : value);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void setItem(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (!validKey(key) || value == null || value.getBytes(StandardCharsets.UTF_8).length > MAX_VALUE_BYTES) {
            call.reject("Clave o valor no permitido");
            return;
        }
        synchronized (lock) {
            try {
                String enc;
                try {
                    enc = encrypt(key, value);
                } catch (Exception first) {
                    // Solo una clave perdida o invalidada se destruye y regenera (una vez). Cualquier otro
                    // fallo rechaza la llamada SIN tocar la clave ni la sesión ya guardada.
                    if (!keyLost(first)) throw first;
                    deleteKey();
                    enc = encrypt(key, value);
                }
                if (!prefs().edit().putString(key, enc).commit()) {
                    call.reject("No se pudo guardar");
                    return;
                }
            } catch (Exception e) {
                call.reject("No se pudo guardar");
                return;
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void removeItem(PluginCall call) {
        String key = call.getString("key");
        if (!validKey(key)) {
            call.reject("Clave no permitida");
            return;
        }
        synchronized (lock) {
            // commit() (síncrono) para saber si falló: un cierre de sesión no puede dejar la sesión guardada.
            boolean ok = prefs().edit().remove(key).commit();
            if (!ok) {
                // Último recurso: borrar todo el archivo de preferencias del plugin.
                ok = prefs().edit().clear().commit();
            }
            if (!ok) {
                call.reject("No se pudo borrar");
                return;
            }
        }
        call.resolve();
    }
}
