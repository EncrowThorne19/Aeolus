// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

import android.content.Context
import android.graphics.Canvas
import android.os.Build
import android.view.MotionEvent
import com.facebook.react.views.view.ReactViewGroup
import kotlin.math.hypot

/** A piece of glass of its own size behind its children, which stay ordinary views. */
open class GlassView(context: Context) : ReactViewGroup(context) {
    protected val density = resources.displayMetrics.density
    private val backdrop =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) Backdrop(this) { looked() } else null
    internal val material = GlassMaterial(density) { drawBehind(it) }

    /** Whether it swells under a finger and gives way to it. A pane that holds a field stays still. */
    var yields = false

    /** Reduced motion. */
    var still = false
        set(value) {
            field = value
            if (value) rest()
        }

    /** Light gathers under a finger in any case. */
    private val press = Spring()
    private val pullX = Spring()
    private val pullY = Spring()
    private var downX = 0f
    private var downY = 0f
    private val ticker = Ticker { seconds ->
        press.advance(seconds)
        pullX.advance(seconds)
        pullY.advance(seconds)
        invalidate()
        !(press.settled && pullX.settled && pullY.settled)
    }

    internal fun look(change: GlassMaterial.() -> Unit) {
        material.change()
        invalidate()
    }

    fun setRound(round: Float) = look { radius = round * density }

    /** What is behind it looks different in this frame. */
    protected open fun looked() = material.refresh()

    protected fun drawBehind(canvas: Canvas) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) backdrop?.draw(canvas)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        GlassQuality.attach(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) backdrop?.attach()
    }

    override fun onDetachedFromWindow() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) backdrop?.detach()
        GlassQuality.detach(this)
        rest()
        material.release()
        super.onDetachedFromWindow()
    }

    private fun rest() {
        ticker.stop()
        press.jump(0f)
        pullX.jump(0f)
        pullY.jump(0f)
        invalidate()
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (yields) feel(event)
        return super.dispatchTouchEvent(event)
    }

    private fun feel(event: MotionEvent) {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = event.x
                downY = event.y
                press(1f)
            }
            MotionEvent.ACTION_MOVE -> if (!still) {
                val x = event.x - downX
                val y = event.y - downY
                val length = hypot(x, y)
                val share = if (length == 0f) 0f else yielding(length, PULL * density) / length
                pullX.jump(x * share)
                pullY.jump(y * share)
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                press(0f)
                pullX.go(0f, Pace.Answer)
                pullY.go(0f, Pace.Answer)
            }
            else -> return
        }
        material.touchX = event.x
        material.touchY = event.y
        ticker.start()
        invalidate()
    }

    private fun press(target: Float) = if (still) press.jump(target) else press.go(target, Pace.Answer)

    private fun swell() = if (still) 0f else SWELL * density * press.value

    override fun dispatchDraw(canvas: Canvas) {
        val swell = swell()
        val x = pullX.value
        val y = pullY.value
        material.pressure = press.value.coerceIn(0f, 1f)
        material.box.set(x - swell, y - swell, width + x + swell, height + y + swell)
        material.draw(canvas)
        canvas.save()
        give(canvas)
        drawContent(canvas)
        canvas.restore()
    }

    /** Move the content with the glass. */
    protected fun give(canvas: Canvas) {
        if (width == 0 || height == 0) return
        val grown = 2 * swell()
        canvas.translate(pullX.value, pullY.value)
        canvas.scale(1 + grown / width, 1 + grown / height, width / 2f, height / 2f)
    }

    protected open fun drawContent(canvas: Canvas) = super.dispatchDraw(canvas)
}
