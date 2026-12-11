package com.clouddynasty.resilientmesh

import com.clouddynasty.resilientmesh.hardware.HardwareNode
import com.clouddynasty.resilientmesh.hardware.TransportType
import com.clouddynasty.resilientmesh.model.Message
import com.clouddynasty.resilientmesh.model.MessageType
import org.junit.Assert.*
import org.junit.Test

class HardwareBridgeTest {

    @Test
    fun `hardware node model holds radio metadata`() {
        val node = HardwareNode(
            id = "n1",
            displayName = "Heltec-V3",
            transportType = TransportType.MESHTASTIC_BLE,
            macAddress = "11:22:33:44:55:66",
            firmwareVersion = "2.5.0",
            batteryPercent = 64,
            isConnected = true
        )
        assertEquals(TransportType.MESHTASTIC_BLE, node.transportType)
        assertEquals(64, node.batteryPercent)
        assertTrue(node.isConnected)
    }

    @Test
    fun `SOS message is marked for bridge priority`() {
        val sos = Message(
            senderId = "phone",
            senderName = "PhoneA",
            content = "SOS",
            type = MessageType.SOS,
            isEmergency = true
        )
        assertTrue(sos.isEmergency)
        assertEquals(MessageType.SOS, sos.type)
        assertTrue(sos.maxHopsForType() > Message.MAX_HOPS)
    }

    @Test
    fun `transport types cover phone and radio paths`() {
        val types = TransportType.values().map { it.name }.toSet()
        assertTrue(types.contains("NEARBY_PHONE"))
        assertTrue(types.contains("MESHTASTIC_BLE"))
        assertTrue(types.contains("MESHTASTIC_USB"))
    }
}
