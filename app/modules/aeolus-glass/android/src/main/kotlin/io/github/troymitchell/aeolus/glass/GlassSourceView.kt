// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.RenderNode
import android.os.Build
import android.view.View
import com.facebook.react.views.view.ReactViewGroup

/**
 * Content that glass can lie on. It looks like any other view. Its drawing goes through a node of its
 * own, which a glass draws a second time, bent.
 *
 * Glass must never be inside its own source: it would have to show itself. What floats is a sibling
 * after the source, not a child of it.
 */
class GlassSourceView(context: Context) : ReactViewGroup(context) {
    internal val node =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) RenderNode("glass source") else null

    /** The color where the content covers nothing. */
    var base = Color.TRANSPARENT
        set(value) {
            field = value
            changes++
            invalidate()
        }

    /** Something lies above all of it, also above its glass, which keeps its picture until then. */
    var covered = false
        set(value) {
            if (field == value) return
            field = value
            if (value) return
            changes++
            invalidate()
        }

    /** Grows whenever anything inside will be drawn differently. */
    internal var changes = 0
        private set

    init {
        // The background belongs to what the glass shows.
        setWillNotDraw(false)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        Backdrop.add(this)
    }

    override fun onDetachedFromWindow() {
        Backdrop.remove(this)
        super.onDetachedFromWindow()
    }

    /** Android tells every ancestor about each view that has to be drawn again, also in a scroll. */
    override fun onDescendantInvalidated(child: View, target: View) {
        super.onDescendantInvalidated(child, target)
        if (!covered) changes++
    }

    override fun draw(canvas: Canvas) {
        val node = node
        if (node == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !canvas.isHardwareAccelerated)
            return super.draw(canvas)
        node.setPosition(0, 0, width, height)
        node.setClipToBounds(clipChildren)
        val recording = node.beginRecording()
        try {
            super.draw(recording)
        } finally {
            node.endRecording()
        }
        canvas.drawRenderNode(node)
        // A child that came or went is known only now, after the glass has looked.
        if (!covered) Backdrop.drawn(this)
    }
}
