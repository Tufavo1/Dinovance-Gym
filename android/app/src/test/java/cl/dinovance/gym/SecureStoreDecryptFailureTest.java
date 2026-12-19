package cl.dinovance.gym;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.security.InvalidAlgorithmParameterException;
import java.security.KeyStoreException;
import java.security.ProviderException;
import java.security.UnrecoverableKeyException;
import javax.crypto.AEADBadTagException;
import javax.crypto.IllegalBlockSizeException;
import org.junit.Test;

/** Qué fallos de descifrado borran la sesión guardada (definitivos) y cuáles no (transitorios). */
public class SecureStoreDecryptFailureTest {

    @Test
    public void definitiveFailuresDeleteTheEntry() {
        assertTrue(SecureStorePlugin.definitiveDecryptFailure(new AEADBadTagException()));
        assertTrue(SecureStorePlugin.definitiveDecryptFailure(new IllegalBlockSizeException()));
        assertTrue(SecureStorePlugin.definitiveDecryptFailure(new InvalidAlgorithmParameterException()));
        assertTrue(SecureStorePlugin.definitiveDecryptFailure(new IllegalArgumentException()));
        assertTrue(SecureStorePlugin.definitiveDecryptFailure(new IllegalStateException()));
        assertTrue(SecureStorePlugin.definitiveDecryptFailure(new UnrecoverableKeyException()));
    }

    @Test
    public void transientFailuresKeepTheEntry() {
        assertFalse(SecureStorePlugin.definitiveDecryptFailure(new KeyStoreException()));
        assertFalse(SecureStorePlugin.definitiveDecryptFailure(new ProviderException()));
        assertFalse(SecureStorePlugin.definitiveDecryptFailure(new IOException()));
        assertFalse(SecureStorePlugin.definitiveDecryptFailure(new RuntimeException()));
    }
}
