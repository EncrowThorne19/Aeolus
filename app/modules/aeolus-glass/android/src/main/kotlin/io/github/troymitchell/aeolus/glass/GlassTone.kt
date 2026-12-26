// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

import android.graphics.Color
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * How the glass keeps text readable, whatever is behind it.
 *
 * Nothing is measured and nothing adapts a moment too late: every point is mixed with the veil until
 * its brightness is on the right side of [bound]. Over content that is fine already, the glass stays
 * clear.
 *
 * With dark ink the veil is white, and `y`, the weighted sum of the encoded channels, has to reach
 * the bound. The mix has exactly `(1 - a) y + a`. The luminance of WCAG is the same sum of the
 * decoded channels. Decoding is convex, so the luminance is at least that of a grey with this y.
 *
 * With light ink the veil is dark, and the sum of the squared channels must not pass the bound.
 * Squares are convex, so the mix has at most `(1 - a) y + a y(veil)`, and above black, squaring gives
 * more than decoding does.
 *
 * GLASS_SHADER does the same for each point. Change both or none.
 */
internal enum class GlassTone(
    val red: Float,
    val green: Float,
    val blue: Float,
    val bound: Float,
    val darkInk: Boolean,
) {
    /** Dark ink on light glass: 0.74 is a luminance of 0.5, on which ink at 74 % still has 4.5:1. */
    Light(1f, 1f, 1f, bound = .74f, darkInk = true),

    /** Light ink on dark glass. */
    Dark(23 / 255f, 23 / 255f, 28 / 255f, bound = .10f, darkInk = false),
    ;

    val color = Color.rgb((red * 255).roundToInt(), (green * 255).roundToInt(), (blue * 255).roundToInt())

    /** The share of the veil that a point of this color needs. */
    fun amount(r: Float, g: Float, b: Float): Float {
        val need = if (darkInk) {
            val y = luma(r, g, b)
            (bound - y) / max(1 - y, .001f)
        } else {
            val y = luma(r * r, g * g, b * b)
            (y - bound) / max(y - luma(red * red, green * green, blue * blue), .001f)
        }
        return need.coerceIn(LEAST, 1f)
    }

    /**
     * One amount for everything: what the worst content needs. For Android 12, which can blur but
     * not decide point by point.
     */
    val even = if (darkInk) amount(0f, 0f, 0f) else amount(1f, 1f, 1f)

    companion object {
        /** How much of the veil lies over everything, also where text could do without. */
        const val LEAST = .42f
    }
}

private fun luma(r: Float, g: Float, b: Float) = .2126f * r + .7152f * g + .0722f * b
