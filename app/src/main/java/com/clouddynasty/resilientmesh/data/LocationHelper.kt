package com.clouddynasty.resilientmesh.data

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import androidx.core.content.ContextCompat

/**
 * Phase 4 — lightweight last-known location helper.
 * Uses LocationManager (no Google Play Services dependency beyond Nearby).
 * Returns null if permission missing or no fix available.
 */
object LocationHelper {

    data class Fix(
        val latitude: Double,
        val longitude: Double,
        val accuracyMeters: Float,
        val provider: String,
        val time: Long
    )

    @SuppressLint("MissingPermission")
    fun lastKnown(context: Context): Fix? {
        if (!hasPermission(context)) return null
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null
        val providers = listOf(
            LocationManager.GPS_PROVIDER,
            LocationManager.NETWORK_PROVIDER
        )
        var best: Location? = null
        for (p in providers) {
            try {
                if (!lm.isProviderEnabled(p)) continue
                val loc = lm.getLastKnownLocation(p) ?: continue
                if (best == null || loc.accuracy < best.accuracy) best = loc
            } catch (_: SecurityException) {
                return null
            } catch (_: Exception) {
                // ignore individual provider failures
            }
        }
        return best?.let {
            Fix(
                latitude = it.latitude,
                longitude = it.longitude,
                accuracyMeters = it.accuracy,
                provider = it.provider ?: "unknown",
                time = it.time
            )
        }
    }

    fun hasPermission(context: Context): Boolean {
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
        val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
        return fine == PackageManager.PERMISSION_GRANTED || coarse == PackageManager.PERMISSION_GRANTED
    }

    /** OpenStreetMap / geo URI for offline-map handoff or external map apps */
    fun geoUri(lat: Double, lon: Double): String = "geo:$lat,$lon?q=$lat,$lon"

    fun osmLink(lat: Double, lon: Double, zoom: Int = 16): String =
        "https://www.openstreetmap.org/?mlat=$lat&mlon=$lon#map=$zoom/$lat/$lon"
}
