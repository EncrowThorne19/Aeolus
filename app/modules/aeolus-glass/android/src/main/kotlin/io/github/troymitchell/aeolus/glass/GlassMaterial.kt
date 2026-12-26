// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.os.Build
import kotlin.math.min
import kotlin.math.roundToInt

/** Towards the light, from above and a little from the left. The length is 1. */
internal const val LIGHT_X = -.5227f
internal const val LIGHT_Y = -.8525f

/**
 * One piece of glass in the form that [GlassQuality] allows. [behind] draws what it lies on, in the
 * pixels of its owner.
 */
internal class GlassMaterial(private val density: Float, val behind: Behind) {
    fun interface Behind {
        fun draw(canvas: Canvas)
    }

    var style = GlassStyle.Bar
        set(value) {
            field = value
            blur = BlurMaskFilter(value.shadow * .6f * density, BlurMaskFilter.Blur.NORMAL)
        }
    var dark = false
        set(value) {
            field = value
            light = rim(value)
        }

    /** Its color where nothing shows through. */
    var solid = Color.WHITE
    var ink = Color.BLACK

    /** Where it is, and the radius of its corners. */
    val box = RectF()
    var radius = 0f
    var alpha = 1f

    /** How firmly a finger holds it, and where. */
    var pressure = 0f
    var touchX = 0f
    var touchY = 0f

    val tone get() = if (dark) GlassTone.Dark else GlassTone.Light

    private val layers =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) GlassLayers(this, density) else null
    private val shape = Path()
    private val line = Path()
    private val inner = RectF()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val turn = Matrix()
    private var blur = BlurMaskFilter(style.shadow * .6f * density, BlurMaskFilter.Blur.NORMAL)
    private var light = rim(false)

    /** With [again] nothing about the piece has changed since it was drawn last. */
    fun draw(canvas: Canvas, again: Boolean = false) {
        if (box.width() < 1f || box.height() < 1f || alpha <= 0f) return
        // A picture of the window for something else has no layers.
        val quality = if (canvas.isHardwareAccelerated) GlassQuality.current else GlassQuality.Solid
        if (quality == GlassQuality.Lens && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
            layers?.drawLens(canvas, again)
        else drawFlat(canvas, quality)
    }

    /** The backdrop has changed. */
    fun refresh() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && GlassQuality.current != GlassQuality.Solid)
            layers?.refresh()
    }

    fun release() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) layers?.release()
    }

    /** Without the shader the shadow, the veil and the rim are drawn one after the other. */
    private fun drawFlat(canvas: Canvas, quality: GlassQuality) {
        val faded = alpha < 1f
        if (faded) {
            val room = style.shadow * 2 * density
            canvas.saveLayerAlpha(
                box.left - room,
                box.top - room,
                box.right + room,
                box.bottom + room,
                (alpha * 255).roundToInt(),
            )
        }
        continuousPath(shape, box, radius)
        shadow(canvas)
        paint.style = Paint.Style.FILL
        if (quality == GlassQuality.Frost && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            canvas.save()
            canvas.clipPath(shape)
            layers?.drawFrost(canvas)
            // The light of a touch lies below the veil, which has to keep the text readable.
            fill(canvas, Color.WHITE, .4f * pressure)
            if (style.veiled) fill(canvas, tone.color, tone.even)
            canvas.restore()
        } else {
            if (style.veiled) fill(canvas, solid, 1f) else fill(canvas, ink, .10f)
            fill(canvas, ink, .05f * pressure)
        }
        edge(canvas)
        if (faded) canvas.restore()
    }

    private fun fill(canvas: Canvas, color: Int, share: Float) {
        if (share <= 0f) return
        paint.color = color
        paint.alpha = (Color.alpha(color) * share.coerceAtMost(1f)).roundToInt()
        canvas.drawPath(shape, paint)
    }

    /** Around the shape only: under glass it would show through. */
    private fun shadow(canvas: Canvas) {
        // Before Android 9 the GPU draws no blurred path.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return
        canvas.save()
        canvas.clipOutPath(shape)
        canvas.translate(0f, 5 * density)
        paint.style = Paint.Style.FILL
        paint.maskFilter = blur
        fill(canvas, Color.BLACK, if (dark) .5f else .12f)
        paint.maskFilter = null
        canvas.restore()
    }

    private fun edge(canvas: Canvas) {
        val half = density / 2
        inner.set(box)
        inner.inset(half, half)
        continuousPath(line, inner, radius - half)
        val reach = min(box.width(), box.height()) / 2
        turn.setScale(reach, reach)
        turn.postTranslate(box.centerX(), box.centerY())
        light.setLocalMatrix(turn)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = density
        paint.color = Color.BLACK
        paint.shader = light
        canvas.drawPath(line, paint)
        paint.shader = null
        if (dark) return
        paint.strokeWidth = half
        fill(canvas, ink, .08f)
    }

    private fun rim(dark: Boolean): LinearGradient {
        val strength = if (dark) .34f else .9f
        fun white(share: Float) = Color.argb((strength * share * 255).roundToInt(), 255, 255, 255)
        return LinearGradient(
            LIGHT_X,
            LIGHT_Y,
            -LIGHT_X,
            -LIGHT_Y,
            intArrayOf(white(1f), white(.25f), white(.6f)),
            null,
            Shader.TileMode.CLAMP,
        )
    }
}
