// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

import android.graphics.Path
import android.graphics.RectF
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/**
 * Give [path] the outline of a rectangle whose corners ease into their curve instead of starting it
 * at once: a circle's curvature jumps from nothing to 1/r, and the eye sees where.
 *
 * Each corner is an arc in the middle with a cubic on both sides. [smoothing] is how much of the
 * arc the cubics take, and they need up to 1 + [smoothing] radii of the side. A shape with less
 * room gets less smoothing, down to the plain arc of a capsule.
 */
internal fun continuousPath(path: Path, box: RectF, radius: Float, smoothing: Float = .6f) {
    path.rewind()
    val room = min(box.width(), box.height()) / 2
    if (room <= 0f) return
    val r = min(radius, room)
    if (r <= 0f) return path.addRect(box, Path.Direction.CW)
    val s = min(smoothing, room / r - 1f).coerceIn(0f, 1f)
    if (s == 0f) return path.addRoundRect(box, r, r, Path.Direction.CW)

    // The corner at the top right, seen from its tip: x runs back along the top, y down the side
    val reach = r * (1 + s)
    val arc = PI.toFloat() / 2 * (1 - s)
    val turn = (PI.toFloat() / 2 - arc) / 2
    val chord = r * sin(arc / 2) * sqrt(2f)
    val lead = r * tan(turn / 2)
    val c = lead * cos(turn)
    val d = c * tan(turn)
    val b = (reach - chord - c - d) / 3
    val a = 2 * b
    val degrees = 180 / PI.toFloat()

    // One corner is drawn four times, turned about the middle. Width and height swap each time
    path.moveTo(box.centerX(), box.top)
    for (quarter in 0..3) {
        val across = if (quarter % 2 == 0) box.width() / 2 else box.height() / 2
        val down = if (quarter % 2 == 0) box.height() / 2 else box.width() / 2
        fun x(x: Float, y: Float) = box.centerX() + when (quarter) { 0 -> x; 1 -> -y; 2 -> -x; else -> y }
        fun y(x: Float, y: Float) = box.centerY() + when (quarter) { 0 -> y; 1 -> x; 2 -> -y; else -> -x }
        fun ease(x1: Float, y1: Float, x2: Float, y2: Float, x3: Float, y3: Float) =
            path.cubicTo(x(x1, y1), y(x1, y1), x(x2, y2), y(x2, y2), x(x3, y3), y(x3, y3))
        path.lineTo(x(across - reach, -down), y(across - reach, -down))
        ease(
            across - reach + a, -down,
            across - reach + a + b, -down,
            across - reach + a + b + c, -down + d,
        )
        val centerX = x(across - r, -down + r)
        val centerY = y(across - r, -down + r)
        path.arcTo(
            centerX - r, centerY - r, centerX + r, centerY + r,
            -90 + 90f * quarter + turn * degrees, arc * degrees, false,
        )
        ease(
            across, -down + reach - a - b,
            across, -down + reach - a,
            across, -down + reach,
        )
    }
    path.close()
}
