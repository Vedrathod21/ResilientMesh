package com.clouddynasty.resilientmesh.ui

import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.clouddynasty.resilientmesh.databinding.ItemMessageBinding
import com.clouddynasty.resilientmesh.model.Message
import com.clouddynasty.resilientmesh.model.MessageType
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MessageAdapter : ListAdapter<Message, MessageAdapter.VH>(DIFF) {

    companion object {
        private val DIFF = object : DiffUtil.ItemCallback<Message>() {
            override fun areItemsTheSame(a: Message, b: Message) = a.id == b.id
            override fun areContentsTheSame(a: Message, b: Message) = a == b
        }
        private val timeFmt = SimpleDateFormat("HH:mm:ss", Locale.getDefault())
    }

    class VH(val binding: ItemMessageBinding) : RecyclerView.ViewHolder(binding.root)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val binding = ItemMessageBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        return VH(binding)
    }

    override fun onBindViewHolder(holder: VH, position: Int) {
        val msg = getItem(position)
        holder.binding.apply {
            textSender.text = buildString {
                append(msg.senderName)
                if (msg.hopCount > 0) append(" · ${msg.hopCount} hop")
                when (msg.type) {
                    MessageType.SOS -> append(" · SOS")
                    MessageType.LOCATION -> append(" · LOC")
                    else -> if (msg.isEmergency) append(" · SOS")
                }
            }
            textContent.text = buildString {
                append(msg.content)
                if (msg.hasLocation() && msg.type != MessageType.SOS) {
                    append("\n📍 ${msg.locationSummary()}")
                }
            }
            textTime.text = timeFmt.format(Date(msg.timestamp))
            when {
                msg.isEmergency || msg.type == MessageType.SOS -> {
                    root.setBackgroundColor(0x33C8A96B)
                    textContent.setTextColor(0xFFC8A96B.toInt())
                }
                msg.type == MessageType.LOCATION -> {
                    root.setBackgroundColor(0x22315D91)
                    textContent.setTextColor(0xFFD9E0E8.toInt())
                }
                else -> {
                    root.setBackgroundColor(0x00101827)
                    textContent.setTextColor(0xFFF4F3EF.toInt())
                }
            }
        }
    }
}
