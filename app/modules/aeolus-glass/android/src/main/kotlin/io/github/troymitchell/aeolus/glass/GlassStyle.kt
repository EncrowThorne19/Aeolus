// SPDX-License-Identifier: AGPL-3.0-only
// Ported from Janus, see NOTICE.
package io.github.troymitchell.aeolus.glass

/**
 * The body of a glass: how thick, how frosted, how it lies. Lengths are in dp and follow the size of
 * the thing. All numbers of the material belong here.
 */
internal enum class GlassStyle(
    /** How far the blur reaches. */
    val frost: Float,
    /** Width of the rounded edge, where light bends. */
    val edge: Float,
    /** Thickness of the slab below the edge: how far it bends. */
    val depth: Float,
    /** The reach of the shadow. */
    val shadow: Float,
    /** How far red and blue part, as a share of the bend. */
    val dispersion: Float = .03f,
    val zoom: Float = 1f,
    /** False for glass that carries no text of its own: it is as clear as it can be. */
    val veiled: Boolean = true,
) {
    /** A navigation bar and what floats at its height. */
    Bar(frost = 6f, edge = 22f, depth = 18f, shadow = 24f),

    /** Buttons and capsules by themselves. */
    Button(frost = 5f, edge = 18f, depth = 15f, shadow = 16f),

    /** What a finger holds. */
    Lens(frost = 0f, edge = 16f, depth = 7f, shadow = 12f, dispersion = .05f, zoom = 1.14f, veiled = false),
}

/** How much larger a yielding glass gets on each side under a finger, in dp. */
internal const val SWELL = 3f

/** How far a yielding glass follows a finger at most, in dp. */
internal const val PULL = 6f
