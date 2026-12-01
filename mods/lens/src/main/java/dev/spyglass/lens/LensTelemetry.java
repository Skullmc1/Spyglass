package dev.spyglass.lens;

import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.function.BiConsumer;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;

public final class LensTelemetry {
    private static final int MAX_CHAT = 40;
    private static final ConcurrentLinkedDeque<String> recentChat = new ConcurrentLinkedDeque<>();
    private static volatile String lastTitle;
    private static volatile String lastSubtitle;
    private static volatile String lastActionBar;
    private static volatile BiConsumer<String, JsonObject> eventSink = (ev, payload) -> {};

    private LensTelemetry() {}

    public static void setEventSink(BiConsumer<String, JsonObject> sink) {
        eventSink = sink != null ? sink : (ev, payload) -> {};
    }

    public static void onChatMessage(String text) {
        if (text == null || text.isEmpty()) return;
        recentChat.addLast(text);
        while (recentChat.size() > MAX_CHAT) {
            recentChat.pollFirst();
        }
        JsonObject payload = new JsonObject();
        payload.addProperty("message", text);
        eventSink.accept("chat", payload);
    }

    public static void onTitle(String title) {
        lastTitle = title;
        JsonObject payload = new JsonObject();
        if (title != null) payload.addProperty("title", title);
        if (lastSubtitle != null) payload.addProperty("subtitle", lastSubtitle);
        eventSink.accept("title", payload);
    }

    public static void onSubtitle(String subtitle) {
        lastSubtitle = subtitle;
        JsonObject payload = new JsonObject();
        if (lastTitle != null) payload.addProperty("title", lastTitle);
        if (subtitle != null) payload.addProperty("subtitle", subtitle);
        eventSink.accept("title", payload);
    }

    public static void onClearTitles() {
        lastTitle = null;
        lastSubtitle = null;
    }

    public static void onActionBar(String text) {
        lastActionBar = text;
        if (text != null && !text.isEmpty()) {
            JsonObject payload = new JsonObject();
            payload.addProperty("text", text);
            eventSink.accept("actionbar", payload);
        }
    }

    public static void onScreenChange(Screen screen) {
        if (screen != null) {
            JsonObject payload = new JsonObject();
            payload.addProperty("className", screen.getClass().getName());
            payload.addProperty("title", screen.getTitle().getString());
            payload.addProperty("isContainer", screen instanceof AbstractContainerScreen<?>);
            eventSink.accept("gui_open", payload);
        } else {
            eventSink.accept("gui_close", new JsonObject());
        }
    }

    public static List<String> getRecentChat() {
        return new ArrayList<>(recentChat);
    }

    public static String getLastTitle() {
        return lastTitle;
    }

    public static String getLastSubtitle() {
        return lastSubtitle;
    }

    public static String getLastActionBar() {
        return lastActionBar;
    }

    public static void reset() {
        recentChat.clear();
        lastTitle = null;
        lastSubtitle = null;
        lastActionBar = null;
    }
}
