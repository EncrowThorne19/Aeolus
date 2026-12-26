// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.RenderNode
import android.os.Build
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.ViewConfiguration
import com.facebook.react.uimanager.events.NativeGestureUtil
import expo.modules.kotlin.viewevent.EventDispatcher
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.roundToInt

/** From the edge of the bar to the bed of the selected tab, in dp. */
private const val INSET = 4f

/** How much larger than the bed the lens is on each side, in dp. */
private const val GROW = 11f

/** A finger this far above or below the bar gives up, in dp. */
private const val AWAY = 56f

/** How long a tab may take to become the selected one after its press, in milliseconds. */
private const val ANSWER = 500L

/**
 * A bar of equal tabs, its children, with a selection that travels: a quiet bed at rest, and under
 * a finger a lens that follows it and shows larger what it passes. What is held is glass, what is
 * settled is solid.
 *
 * A tap stays a press of its child, so a press by a keyboard or a screen reader is the same thing.
 * Once the finger slides, the bar takes the gesture away from the child and reports [onPick] itself.
 */
class GlassTabsView(context: Context) : GlassView(context) {
    private val onPick by EventDispatcher<Map<String, Int>>()

    private var selected = -1
    private val place = Spring()
    private val hold = Spring()

    /** In tabs per second, smooth enough to be seen. */
    private var speed = 0f
    private var last = 0f

    private var pointer = -1
    private var startX = 0f
    private var startY = 0f
    private var goal = 0f
    private var near = 0

    /** The lens is where the finger is. */
    private var caught = false

    /** The gesture belongs to the bar and no longer to a tab. */
    private var taken = false
    private val slop = ViewConfiguration.get(context).scaledTouchSlop

    private val bed = RectF()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val row =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) RenderNode("glass tabs").apply { clipToBounds = false } else null
    private val lens = GlassMaterial(density) { canvas ->
        drawBehind(canvas)
        material.draw(canvas, again = true)
        give(canvas)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) row?.let(canvas::drawRenderNode)
    }.apply { style = GlassStyle.Lens }

    private val ticker = Ticker { seconds -> advance(seconds) }
    private val unanswered = Runnable { settle(selected) }

    init {
        yields = true
    }

    fun select(index: Int) {
        removeCallbacks(unanswered)
        if (index == selected) return
        val first = selected < 0
        selected = index
        if (pointer >= 0) return
        if (first) place.jump(index.toFloat()) else settle(index)
        invalidate()
    }

    private fun settle(index: Int) {
        caught = false
        move(index.toFloat(), Pace.Travel)
    }

    private fun move(target: Float, pace: Pace) {
        goal = target
        if (still) place.jump(target) else place.go(target, pace)
        ticker.start()
    }

    private fun advance(seconds: Float): Boolean {
        place.advance(seconds)
        if (still) hold.jump(hold.target) else hold.advance(seconds)
        if (seconds > 0) speed += ((place.value - last) / seconds - speed) * .3f
        last = place.value
        val calm = still || abs(speed) < .05f
        if (calm) speed = 0f
        invalidate()
        return !(place.settled && hold.settled && calm)
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(unanswered)
        ticker.stop()
        pointer = -1
        hold.jump(0f)
        place.jump(selected.toFloat())
        speed = 0f
        lens.release()
        super.onDetachedFromWindow()
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        follow(event)
        return super.dispatchTouchEvent(event)
    }

    private fun follow(event: MotionEvent) {
        if (childCount == 0) return
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                removeCallbacks(unanswered)
                pointer = event.getPointerId(0)
                startX = event.x
                startY = event.y
                taken = false
                caught = false
                val at = placeAt(event.x, width.toFloat(), childCount)
                near = tabAt(at, childCount)
                if (near != selected) tick()
                hold.go(1f, Pace.Answer)
                move(at, Pace.Travel)
            }
            MotionEvent.ACTION_MOVE -> {
                val index = event.findPointerIndex(pointer)
                if (index < 0) return
                slide(event, event.getX(index), event.getY(index))
            }
            MotionEvent.ACTION_POINTER_UP ->
                if (event.getPointerId(event.actionIndex) == pointer) release(event, true)
            MotionEvent.ACTION_UP -> if (pointer >= 0) release(event, true)
            MotionEvent.ACTION_CANCEL -> if (pointer >= 0) release(event, false)
        }
    }

    private fun slide(event: MotionEvent, x: Float, y: Float) {
        val given = max(-y, y - height) > AWAY * density
        val at = if (given) selected.toFloat() else placeAt(x, width.toFloat(), childCount)
        val tab = tabAt(at, childCount)
        if (!taken && (tab != near || hypot(x - startX, y - startY) > slop)) take(event)
        if (tab != near) {
            near = tab
            tick()
        }
        if (at == goal) return
        // The lens catches up once, then it is where the finger is.
        if (given) caught = false else if (abs(place.value - at) < .08f) caught = true
        if (caught) {
            goal = at
            place.jump(at)
            ticker.start()
        } else {
            move(at, Pace.Answer)
        }
    }

    private fun take(event: MotionEvent) {
        taken = true
        parent?.requestDisallowInterceptTouchEvent(true)
        NativeGestureUtil.notifyNativeGestureStarted(this, event)
    }

    private fun release(event: MotionEvent, lifted: Boolean) {
        val index = event.actionIndex
        val y = event.getY(index)
        // A quick finger lifts past its last move. React has seen a tap end by now, so a press that
        // is still its own stays with the tab it began on.
        if (lifted && taken) slide(event, event.getX(index), y)
        pointer = -1
        hold.go(0f, Pace.Travel)
        val picks = lifted && max(-y, y - height) <= AWAY * density
        settle(if (picks) near else selected)
        if (taken) {
            NativeGestureUtil.notifyNativeGestureEnded(this, event)
            if (picks) onPick(mapOf("index" to near))
        }
        // The owner decides. Go back if it keeps the tab it has.
        if (picks && near != selected) postDelayed(unanswered, ANSWER)
    }

    private fun tick() {
        performHapticFeedback(
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) HapticFeedbackConstants.SEGMENT_TICK
            else HapticFeedbackConstants.CLOCK_TICK,
        )
    }

    override fun looked() {
        super.looked()
        if (hold.value > 0f) lens.refresh()
    }

    override fun dispatchDraw(canvas: Canvas) {
        super.dispatchDraw(canvas)
        val held = hold.value
        if (held < .01f || childCount == 0) return
        val length = if (still) 0f else stretch(speed)
        val grow = GROW * density * held
        rest(bed)
        bed.inset(-grow, -grow)
        bed.inset(-bed.width() * length / 2, bed.height() * length * .35f)
        lens.dark = material.dark
        lens.ink = material.ink
        lens.box.set(bed)
        lens.radius = bed.height() / 2
        lens.alpha = (held * 1.4f).coerceIn(0f, 1f)
        lens.draw(canvas)
        lens.refresh()
    }

    /** Where the bed lies. */
    private fun rest(box: RectF) {
        val tab = width.toFloat() / childCount
        box.set(place.value * tab, 0f, (place.value + 1) * tab, height.toFloat())
        box.inset(INSET * density, INSET * density)
    }

    override fun drawContent(canvas: Canvas) {
        val row = row
        // The lens shows the tabs a second time.
        if (row == null || hold.value <= 0f || Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            !canvas.isHardwareAccelerated
        ) return drawTabs(canvas)
        row.setPosition(0, 0, width, height)
        val recording = row.beginRecording()
        try {
            drawTabs(recording)
        } finally {
            row.endRecording()
        }
        canvas.drawRenderNode(row)
    }

    private fun drawTabs(canvas: Canvas) {
        if (selected >= 0 && childCount > 0) {
            rest(bed)
            paint.color = material.ink
            val share = (if (material.dark) .14f else .08f) * (1 - .8f * hold.value.coerceIn(0f, 1f))
            paint.alpha = (share * 255).roundToInt()
            canvas.drawRoundRect(bed, bed.height() / 2, bed.height() / 2, paint)
        }
        super.drawContent(canvas)
    }
}
