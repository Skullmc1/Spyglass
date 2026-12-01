package dev.spyglass.lens;

public final class LensVirtualMouse {
    private static volatile boolean active = false;
    private static volatile double guiX = 0.0;
    private static volatile double guiY = 0.0;

    private LensVirtualMouse() {}

    public static void set(double x, double y) {
        guiX = x;
        guiY = y;
        active = true;
    }

    public static void clear() {
        active = false;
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
}
