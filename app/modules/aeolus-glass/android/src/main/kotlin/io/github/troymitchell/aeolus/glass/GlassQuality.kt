// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.database.ContentObserver
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings

/** The three forms of the material. */
internal enum class GlassQuality {
    /** Bent light, frost and highlight. Android 13 and newer. */
    Lens,

    /** Frost under an even veil. Android 12. */
    Frost,

    /** Nothing shows through. */
    Solid,
    ;

    companion object {
        /** What the phone can do and the user wants. Known while a glass is attached. */
        var current = Solid
            private set

        private val glasses = ArrayList<GlassView>()
        private var observer: ContentObserver? = null
        private var saver: BroadcastReceiver? = null

        fun attach(glass: GlassView) {
            glasses += glass
            if (glasses.size > 1 || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
            val context = glass.context.applicationContext
            val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
                override fun onChange(selfChange: Boolean) = read(context)
            }
            val saver = object : BroadcastReceiver() {
                override fun onReceive(context: Context, intent: Intent) = read(context)
            }
            context.contentResolver.registerContentObserver(Settings.Global.getUriFor(NO_BLUR), false, observer)
            context.contentResolver.registerContentObserver(Settings.Secure.getUriFor(HIGH_CONTRAST), false, observer)
            context.registerReceiver(saver, IntentFilter(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED))
            this.observer = observer
            this.saver = saver
            read(context)
        }

        fun detach(glass: GlassView) {
            glasses -= glass
            if (glasses.isNotEmpty()) return
            val context = glass.context.applicationContext
            observer?.let(context.contentResolver::unregisterContentObserver)
            saver?.let(context::unregisterReceiver)
            observer = null
            saver = null
        }

        private fun read(context: Context) {
            val now = when {
                wantsSolid(context) -> Solid
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> Lens
                else -> Frost
            }
            if (now == current) return
            current = now
            glasses.forEach { it.invalidate() }
        }
    }
}

/** The switch behind *Reduce blur effects*, and before it had that name, behind *Allow window-level blurs*. */
private const val NO_BLUR = "disable_window_blurs"
private const val HIGH_CONTRAST = "high_text_contrast_enabled"

private fun wantsSolid(context: Context): Boolean {
    if ((context.getSystemService(Context.POWER_SERVICE) as PowerManager).isPowerSaveMode) return true
    // Neither name is part of the public API. A phone that does not let us read them says nothing.
    val blur = runCatching { Settings.Global.getInt(context.contentResolver, NO_BLUR, 0) }
    val contrast = runCatching { Settings.Secure.getInt(context.contentResolver, HIGH_CONTRAST, 0) }
    return blur.getOrDefault(0) == 1 || contrast.getOrDefault(0) == 1
}
