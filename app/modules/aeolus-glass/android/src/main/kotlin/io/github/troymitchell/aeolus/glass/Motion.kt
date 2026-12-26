// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

import android.view.Choreographer
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin
import kotlin.math.sqrt

/** How something moves to where it belongs. Following a finger needs none of it. */
internal enum class Pace(val damping: Float, val stiffness: Float) {
    /** Answer a touch. */
    Answer(.75f, 700f),

    /** Move something to another place. */
    Travel(.9f, 380f),
}

/** A value on a spring. The step is exact, so a late frame changes nothing but its own picture. */
internal class Spring(start: Float = 0f) {
    var value = start
        private set
    var velocity = 0f
        private set
    var target = start
        private set
    private var pace = Pace.Travel

    val settled get() = value == target && velocity == 0f

    fun go(target: Float, pace: Pace) {
        this.target = target
        this.pace = pace
    }

    fun jump(value: Float) {
        this.value = value
        target = value
        velocity = 0f
    }

    fun advance(seconds: Float) {
        if (settled) return
        val omega = sqrt(pace.stiffness)
        val decay = pace.damping * omega
        val turn = omega * sqrt(1 - pace.damping * pace.damping)
        val away = value - target
        val swing = (velocity + decay * away) / turn
        val fade = exp(-decay * seconds)
        val cos = cos(turn * seconds)
        val sin = sin(turn * seconds)
        value = target + fade * (away * cos + swing * sin)
        velocity = fade * ((swing * turn - decay * away) * cos - (away * turn + decay * swing) * sin)
        if (abs(value - target) < REST && abs(velocity) < REST * omega) jump(target)
    }

    private companion object {
        const val REST = .002f
    }
}

/** Calls [step] once for each frame until it returns false. */
internal class Ticker(private val step: Step) : Choreographer.FrameCallback {
    fun interface Step {
        fun step(seconds: Float): Boolean
    }

    private var running = false
    private var last = 0L

    fun start() {
        if (running) return
        running = true
        last = 0
        Choreographer.getInstance().postFrameCallback(this)
    }

    fun stop() {
        running = false
        Choreographer.getInstance().removeFrameCallback(this)
    }

    override fun doFrame(now: Long) {
        // After a pause the movement goes on where it was.
        val seconds = if (last == 0L) 0f else ((now - last) / 1e9f).coerceAtMost(.064f)
        last = now
        running = step.step(seconds) || seconds == 0f
        if (running) Choreographer.getInstance().postFrameCallback(this)
    }
}
