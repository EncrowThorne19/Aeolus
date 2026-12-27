# Expo creates each view through its constructor by reflection.
-keepclassmembers class io.github.troymitchell.aeolus.glass.* extends android.view.View {
  public <init>(android.content.Context);
}
