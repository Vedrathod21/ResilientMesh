package com.clouddynasty.resilientmesh

import com.clouddynasty.resilientmesh.crypto.NoopCryptoEngine
import org.junit.Assert.*
import org.junit.Test

class CryptoEngineTest {
    @Test
    fun `noop engine is passthrough and disabled`() {
        val c = NoopCryptoEngine()
        assertFalse(c.isEnabled())
        val data = "hello-mesh".toByteArray()
        assertArrayEquals(data, c.encrypt(data, ByteArray(0)))
        assertArrayEquals(data, c.decrypt(data, ByteArray(0)))
    }
}
