package com.clouddynasty.resilientmesh.ui

import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.clouddynasty.resilientmesh.databinding.ItemPeerBinding
import com.clouddynasty.resilientmesh.model.Peer

class PeerAdapter(
    private val onConnect: (Peer) -> Unit = {},
    private val onUntrust: (Peer) -> Unit = {}
) : ListAdapter<Peer, PeerAdapter.VH>(DIFF) {

    companion object {
        private val DIFF = object : DiffUtil.ItemCallback<Peer>() {
            override fun areItemsTheSame(a: Peer, b: Peer) = a.endpointId == b.endpointId || a.name == b.name
            override fun areContentsTheSame(a: Peer, b: Peer) = a == b
        }
    }

    class VH(val binding: ItemPeerBinding) : RecyclerView.ViewHolder(binding.root)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val binding = ItemPeerBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        return VH(binding)
    }

    override fun onBindViewHolder(holder: VH, position: Int) {
        val peer = getItem(position)
        holder.binding.apply {
            textPeerName.text = buildString {
                append(peer.name.take(12))
                if (peer.isTrusted) append(" ★")
            }
            viewStatus.setBackgroundColor(
                when {
                    peer.isConnected -> 0xFF4CAF50.toInt()
                    peer.isTrusted -> 0xFFC8A96B.toInt()
                    else -> 0xFF929CAB.toInt()
                }
            )
            root.setOnClickListener { onConnect(peer) }
            root.setOnLongClickListener {
                if (peer.isTrusted) {
                    onUntrust(peer)
                    true
                } else false
            }
        }
    }
}
