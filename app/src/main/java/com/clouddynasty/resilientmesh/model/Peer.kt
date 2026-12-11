package com.clouddynasty.resilientmesh.model

data class Peer(
    val endpointId: String,
    val name: String,
    val isConnected: Boolean = false,
    val lastSeen: Long = System.currentTimeMillis(),
    val isTrusted: Boolean = false
)
