// SPDX-License-Identifier: AGPL-3.0-only
package io.github.troymitchell.aeolus.glass

import android.graphics.Color
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ViewDefinitionBuilder

class GlassModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("AeolusGlass")

        // A release build renames the classes, so each view says its name here.
        View(GlassSourceView::class) {
            Name("Source")
            Prop("base") { view: GlassSourceView, base: Color -> view.base = base.toArgb() }
            Prop("covered") { view: GlassSourceView, covered: Boolean -> view.covered = covered }
        }

        View(GlassView::class) {
            Name("Pane")
            look()
            Prop("kind") { view: GlassView, kind: String ->
                view.look { style = if (kind == "button") GlassStyle.Button else GlassStyle.Bar }
                view.yields = kind == "button"
            }
        }

        View(GlassTabsView::class) {
            Name("Tabs")
            Events("onPick")
            look()
            Prop("selected") { view: GlassTabsView, selected: Int -> view.select(selected) }
        }
    }

    private inline fun <reified T : GlassView> ViewDefinitionBuilder<T>.look() {
        Prop("dark") { view: T, dark: Boolean -> view.look { this.dark = dark } }
        Prop("ink") { view: T, ink: Color -> view.look { this.ink = ink.toArgb() } }
        Prop("solid") { view: T, solid: Color -> view.look { this.solid = solid.toArgb() } }
        Prop("round") { view: T, round: Float -> view.setRound(round) }
        Prop("still") { view: T, still: Boolean -> view.still = still }
    }
}
