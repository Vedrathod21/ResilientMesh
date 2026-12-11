package com.clouddynasty.resilientmesh.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import com.clouddynasty.resilientmesh.R
import com.clouddynasty.resilientmesh.databinding.ActivityMainBinding
import com.clouddynasty.resilientmesh.network.MeshConnectionManager
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import java.util.UUID

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var meshManager: MeshConnectionManager
    private lateinit var messageAdapter: MessageAdapter
    private lateinit var peerAdapter: PeerAdapter

    private val requiredPermissions = buildList {
        add(Manifest.permission.ACCESS_FINE_LOCATION)
        add(Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            add(Manifest.permission.BLUETOOTH_SCAN)
            add(Manifest.permission.BLUETOOTH_ADVERTISE)
            add(Manifest.permission.BLUETOOTH_CONNECT)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            add(Manifest.permission.NEARBY_WIFI_DEVICES)
        }
    }.toTypedArray()

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        if (results.all { it.value }) startMesh()
        else Toast.makeText(this, "Permissions required for offline mesh", Toast.LENGTH_LONG).show()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        val deviceName = "RM-${android.os.Build.MODEL.take(8)}-${UUID.randomUUID().toString().take(4)}"
        meshManager = MeshConnectionManager(this, deviceName) { endpointId, name, token ->
            runOnUiThread { showConnectionDialog(endpointId, name, token) }
        }

        setupRecyclerViews()
        setupButtons()
        observeFlows()
        checkPermissionsAndStart()
    }

    private fun setupRecyclerViews() {
        messageAdapter = MessageAdapter()
        binding.recyclerMessages.apply {
            layoutManager = LinearLayoutManager(this@MainActivity).apply { stackFromEnd = true }
            adapter = messageAdapter
        }
        peerAdapter = PeerAdapter(
            onConnect = { peer ->
                if (!peer.isConnected && peer.endpointId.isNotBlank() && !peer.endpointId.startsWith("trusted-")) {
                    meshManager.requestConnectionTo(peer.endpointId)
                    Toast.makeText(this, "Connecting to ${peer.name}…", Toast.LENGTH_SHORT).show()
                }
            },
            onUntrust = { peer ->
                meshManager.untrust(peer.name)
                Toast.makeText(this, "${peer.name} removed from trusted", Toast.LENGTH_SHORT).show()
            }
        )
        binding.recyclerPeers.apply {
            layoutManager = LinearLayoutManager(this@MainActivity, LinearLayoutManager.HORIZONTAL, false)
            adapter = peerAdapter
        }
    }

    private fun setupButtons() {
        binding.btnToggleDiscovery.setOnClickListener {
            if (binding.btnToggleDiscovery.text.toString().contains("Start")) startMesh()
            else {
                meshManager.stop()
                binding.btnToggleDiscovery.text = getString(R.string.start_discovery)
            }
        }

        binding.btnSend.setOnClickListener {
            val text = binding.editMessage.text?.toString()?.trim().orEmpty()
            if (text.isNotEmpty()) {
                val isEmergency = text.startsWith("SOS", ignoreCase = true) ||
                        text.startsWith("EMERGENCY", ignoreCase = true)
                meshManager.sendMessage(text, isEmergency)
                binding.editMessage.text?.clear()
            }
        }

        binding.btnSos.setOnClickListener {
            AlertDialog.Builder(this)
                .setTitle("Send SOS Broadcast")
                .setMessage("This will broadcast an emergency SOS with your last-known location (if available) to all connected peers, with higher hop budget and longer TTL.")
                .setPositiveButton("Send SOS") { _, _ ->
                    val msg = meshManager.sendSos()
                    Toast.makeText(
                        this,
                        if (msg.hasLocation()) "SOS sent with location" else "SOS sent (no location fix)",
                        Toast.LENGTH_SHORT
                    ).show()
                }
                .setNegativeButton("Cancel", null)
                .show()
        }

        binding.btnLocation.setOnClickListener {
            val msg = meshManager.sendLocation()
            if (msg == null) {
                Toast.makeText(this, "No location available — check GPS / permissions", Toast.LENGTH_LONG).show()
            } else {
                Toast.makeText(this, "Location shared: ${msg.locationSummary()}", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun observeFlows() {
        lifecycleScope.launch {
            meshManager.messages.collectLatest { list ->
                messageAdapter.submitList(list)
                if (list.isNotEmpty()) binding.recyclerMessages.scrollToPosition(list.size - 1)
            }
        }
        lifecycleScope.launch {
            meshManager.peers.collectLatest { map -> peerAdapter.submitList(map.values.toList()) }
        }
        lifecycleScope.launch {
            meshManager.status.collectLatest { binding.textStatus.text = it }
        }
    }

    private fun showConnectionDialog(endpointId: String, name: String, token: String) {
        AlertDialog.Builder(this)
            .setTitle("Connection Request")
            .setMessage("Device “$name” wants to connect.\n\nAuth token: $token\n\nTrust this device for future auto-connect?")
            .setPositiveButton("Trust & Accept") { _, _ -> meshManager.trustAndAccept(endpointId, name) }
            .setNeutralButton("Accept Once") { _, _ -> meshManager.acceptConnection(endpointId) }
            .setNegativeButton("Reject") { _, _ -> meshManager.rejectConnection(endpointId) }
            .setCancelable(false)
            .show()
    }

    private fun checkPermissionsAndStart() {
        val missing = requiredPermissions.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) startMesh()
        else permissionLauncher.launch(requiredPermissions)
    }

    private fun startMesh() {
        meshManager.start()
        binding.btnToggleDiscovery.text = getString(R.string.stop_discovery)
    }

    override fun onDestroy() {
        super.onDestroy()
        meshManager.stop()
    }
}
