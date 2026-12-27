// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

// Where things are in a row of [count] equal tabs. A place counts in tabs from the start: 0 is the
// middle of the first one.

/** The place of a finger. The selection reaches a little over both ends and no further. */
internal fun placeAt(x: Float, width: Float, count: Int) = (x / width * count - .5f).coerceIn(-.12f, count - .88f)

internal fun tabAt(place: Float, count: Int) = place.roundToInt().coerceIn(0, count - 1)

/** How much longer the lens gets at a [speed] in tabs per second. */
internal fun stretch(speed: Float) = min(abs(speed) / 30, .18f)

/** What a glass gives way when it is pulled by [length]. It follows less and less, up to [most]. */
internal fun yielding(length: Float, most: Float) = most * length / sqrt(length * length + most * most * 64)
