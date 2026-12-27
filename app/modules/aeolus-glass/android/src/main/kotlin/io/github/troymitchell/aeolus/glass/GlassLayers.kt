// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

import android.graphics.Canvas
import android.graphics.Rect
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import androidx.annotation.RequiresApi
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min

/**
 * What the render thread draws for a [glass]: a smaller copy of the backdrop gets the blur, and the
 * same in full size gets the shader. A backdrop that changes records the copy again, which is a
 * short list of commands, and nothing else.
 */
@RequiresApi(Build.VERSION_CODES.S)
internal class GlassLayers(private val glass: GlassMaterial, private val density: Float) {
    private val copy = RenderNode("glass backdrop")
    private val body = RenderNode("glass")
    private val area = Rect()
    private val next = Rect()
    private var shrink = 1f
    private var frost = -1f

    /** The bent form. [again] draws the piece as it was drawn last. */
    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    fun drawLens(canvas: Canvas, again: Boolean) {
        if (!again) {
            measure()
            shade()
            body.setAlpha(glass.alpha)
        }
        canvas.drawRenderNode(body)
    }

    /** Only the backdrop, blurred. */
    fun drawFrost(canvas: Canvas) {
        measure()
        canvas.save()
        canvas.translate(area.left.toFloat(), area.top.toFloat())
        canvas.scale(shrink, shrink)
        canvas.drawRenderNode(copy)
        canvas.restore()
    }

    /** Look at the backdrop again. */
    fun refresh() {
        if (area.isEmpty) return
        // Android 12 keeps the blurred picture for as long as the effect is the same object.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) soften()
        val canvas = copy.beginRecording()
        try {
            canvas.drawColor(glass.tone.color)
            canvas.scale(1 / shrink, 1 / shrink)
            canvas.translate(-area.left.toFloat(), -area.top.toFloat())
            glass.behind.draw(canvas)
        } finally {
            copy.endRecording()
        }
    }

    private fun soften() {
        val reach = frost / shrink
        copy.setRenderEffect(
            if (reach > 0) RenderEffect.createBlurEffect(reach, reach, Shader.TileMode.CLAMP) else null,
        )
    }

    fun release() {
        copy.discardDisplayList()
        body.discardDisplayList()
        area.setEmpty()
    }

    /**
     * The layers cover the piece and its shadow. In steps, so that a piece that moves or swells does
     * not make new textures in every frame.
     */
    private fun measure() {
        val style = glass.style
        val box = glass.box
        val around = max(style.shadow * 1.6f, style.frost * 2) * density
        val left = floor((box.left - around) / STEP).toInt() * STEP
        val top = floor((box.top - around) / STEP).toInt() * STEP
        next.set(
            left,
            top,
            left + ceil((box.right + around - left) / STEP).toInt() * STEP,
            top + ceil((box.bottom + around - top) / STEP).toInt() * STEP,
        )
        val blur = style.frost * density
        // Android empties a node that leaves the screen: in another form, between two touches or
        // while the app is in the background.
        val kept = copy.hasDisplayList() && body.hasDisplayList()
        if (kept && next == area && blur == frost) return
        area.set(next)
        // The blur hides that the copy is smaller.
        shrink = if (blur >= 24) 4f else if (blur >= 6) 2f else 1f
        if (blur != frost) {
            frost = blur
            soften()
        }
        copy.setPosition(0, 0, ceil(area.width() / shrink).toInt(), ceil(area.height() / shrink).toInt())
        body.setPosition(area)
        val canvas = body.beginRecording()
        canvas.scale(shrink, shrink)
        canvas.drawRenderNode(copy)
        body.endRecording()
        refresh()
    }

    // An effect cannot change. A glass that a finger holds needs a new one in each frame, and one at
    // rest keeps its own, whatever happens behind it.
    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private fun shade() {
        val shader = shader
        val style = glass.style
        val dark = glass.dark
        val box = glass.box
        val room = min(box.width(), box.height()) / 2
        val round = glass.radius.coerceIn(1f, room)
        shader.setFloatUniform(
            "box",
            box.centerX() - area.left,
            box.centerY() - area.top,
            box.width() / 2,
            box.height() / 2,
        )
        // The corner reaches further along the side than its radius, as far as there is room, and the
        // exponent brings it through the middle of the arc it replaces.
        val extent = min(round * 1.28f, room)
        shader.setFloatUniform("form", extent, -ln(2f) / ln(1 - .2929f * round / extent))
        shader.setFloatUniform(
            "touch",
            glass.touchX - area.left,
            glass.touchY - area.top,
            room * 2,
            glass.pressure * if (dark) .22f else .5f,
        )
        val edge = min(style.edge * density, room)
        shader.setFloatUniform("lens", edge, edge, style.depth * density, style.dispersion)
        shader.setFloatUniform("zoom", style.zoom)
        shader.setFloatUniform("light", LIGHT_X, LIGHT_Y)
        val shadow = style.shadow * density
        if (dark) {
            shader.setFloatUniform("rim", density, .62f, .06f, 0f)
            shader.setFloatUniform("shade", 4 * density, shadow, .5f)
        } else {
            shader.setFloatUniform("rim", 1.2f * density, .95f, .05f, .07f)
            shader.setFloatUniform("shade", 5 * density, shadow, .10f)
        }
        if (style.veiled) {
            val tone = glass.tone
            shader.setFloatUniform("veil", tone.red, tone.green, tone.blue, GlassTone.LEAST)
            shader.setFloatUniform("bound", tone.bound, if (tone.darkInk) 1f else 0f)
            shader.setFloatUniform("vivid", 1.35f)
        } else {
            shader.setFloatUniform("veil", 1f, 1f, 1f, if (dark) .06f else .12f)
            shader.setFloatUniform("bound", 0f, -1f)
            shader.setFloatUniform("vivid", 1f)
        }
        body.setRenderEffect(RenderEffect.createRuntimeShaderEffect(shader, "content"))
    }

    private companion object {
        const val STEP = 32

        /** An effect takes its own copy of the uniforms, so all pieces share one program. */
        @get:RequiresApi(Build.VERSION_CODES.TIRAMISU)
        val shader by lazy(LazyThreadSafetyMode.NONE) { RuntimeShader(GLASS_SHADER) }
    }
}
