package dev.spyglass.lens;

public final class LensVirtualMouse {
    private static volatile boolean active = false;
    private static volatile double guiX = 0.0;
    private static volatile double guiY = 0.0;
    private static volatile boolean shiftHeld = false;
    private static volatile boolean ctrlHeld = false;
    private static volatile boolean altHeld = false;

    private LensVirtualMouse() {}

    public static void set(double x, double y) {
        guiX = x;
        guiY = y;
        active = true;
    }

    public static void setModifiers(boolean shift, boolean ctrl, boolean alt) {
        shiftHeld = shift;
        ctrlHeld = ctrl;
        altHeld = alt;
    }

    public static void clear() {
        active = false;
        shiftHeld = false;
        ctrlHeld = false;
        altHeld = false;
    }

    public static boolean isActive() {
        return active;
    }

    public static double getGuiX() {
        return guiX;
    }

    public static double getGuiY() {
        return guiY;
    }

    public static boolean isShiftHeld() {
        return shiftHeld;
    }

    public static boolean isCtrlHeld() {
        return ctrlHeld;
    }

    public static boolean isAltHeld() {
        return altHeld;
    }
}
