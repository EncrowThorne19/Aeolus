// SPDX-License-Identifier: AGPL-3.0-only
package io.github.troymitchell.aeolus.glass

import android.graphics.Canvas
import android.graphics.Matrix
import android.os.Build
import android.view.View
import android.view.ViewParent
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import kotlin.math.abs

/**
 * What lies behind [view]: the nearest source in the tree, where it is seen from there. Calls
 * [changed] on the way to a frame in which that is different, and never asks for a frame itself.
 */
@RequiresApi(Build.VERSION_CODES.S)
internal class Backdrop(private val view: View, private val changed: Runnable) :
    ViewTreeObserver.OnPreDrawListener {
    private var source: GlassSourceView? = null
    private var known = -1
    private var seen = 0
    private val place = Matrix()
    private val next = Matrix()
    private val own = Matrix()
    private val inverse = Matrix()
    private val before = FloatArray(9)
    private val after = FloatArray(9)

    fun attach() {
        readers += this
        view.viewTreeObserver.addOnPreDrawListener(this)
    }

    fun detach() {
        view.viewTreeObserver.removeOnPreDrawListener(this)
        readers -= this
        source = null
        known = -1
    }

    // Animations of the native driver have moved everything by now.
    override fun onPreDraw(): Boolean {
        var different = false
        if (known != version) {
            known = version
            val found = nearest()
            different = found !== source
            source = found
        }
        val source = source ?: return true.also { if (different) changed.run() }
        if (moved(source)) different = true
        if (seen != source.changes) different = true
        seen = source.changes
        if (different) changed.run()
        return true
    }

    /** Draw it in the pixels of the view. */
    fun draw(canvas: Canvas) {
        val source = source ?: return
        val node = source.node ?: return
        canvas.drawColor(source.base)
        canvas.save()
        canvas.concat(place)
        canvas.drawRenderNode(node)
        canvas.restore()
    }

    /** The source that shares the closest ancestor. One around the view would have to show itself. */
    private fun nearest(): GlassSourceView? {
        var ancestor: ViewParent? = view.parent
        while (ancestor != null) {
            if (ancestor is GlassSourceView) return null
            for (i in sources.indices.reversed()) if (inside(sources[i], ancestor)) return sources[i]
            ancestor = ancestor.parent
        }
        return null
    }

    private fun inside(source: View, ancestor: ViewParent): Boolean {
        var at = source.parent
        while (at != null && at !== ancestor) at = at.parent
        return at != null
    }

    private fun moved(source: View): Boolean {
        own.reset()
        view.transformMatrixToGlobal(own)
        // A glass that a scale has flattened shows nothing.
        if (!own.invert(inverse)) return false
        next.reset()
        source.transformMatrixToGlobal(next)
        next.postConcat(inverse)
        next.getValues(after)
        var same = true
        for (i in after.indices) if (abs(after[i] - before[i]) > 1e-3f) same = false
        if (same) return false
        after.copyInto(before)
        place.set(next)
        return true
    }

    companion object {
        private val sources = ArrayList<GlassSourceView>()
        private val readers = ArrayList<Backdrop>()
        private var version = 0

        fun add(source: GlassSourceView) {
            sources += source
            version++
        }

        fun remove(source: GlassSourceView) {
            sources -= source
            version++
        }

        fun drawn(source: GlassSourceView) {
            for (i in readers.indices) if (readers[i].source === source) readers[i].changed.run()
        }
    }
}
