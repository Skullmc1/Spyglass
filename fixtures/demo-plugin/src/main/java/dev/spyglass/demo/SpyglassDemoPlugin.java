package dev.spyglass.demo;

import java.time.Duration;
import java.util.List;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import net.kyori.adventure.text.format.TextDecoration;
import net.kyori.adventure.text.minimessage.MiniMessage;
import net.kyori.adventure.title.Title;
import org.bukkit.Bukkit;
import org.bukkit.Color;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Display;
import org.bukkit.entity.Player;
import org.bukkit.entity.TextDisplay;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scoreboard.Criteria;
import org.bukkit.scoreboard.DisplaySlot;
import org.bukkit.scoreboard.Objective;
import org.bukkit.scoreboard.Scoreboard;

public final class SpyglassDemoPlugin extends JavaPlugin implements CommandExecutor, Listener {
    private static final MiniMessage MM = MiniMessage.miniMessage();
    private static final Component SHOP_TITLE = MM.deserialize("<gradient:#f59e0b:#ec4899><bold>Arcane Market</bold></gradient>");

    @Override
    public void onEnable() {
        var cmd = getCommand("spyglassdemo");
        if (cmd != null) {
            cmd.setExecutor(this);
        }
        getServer().getPluginManager().registerEvents(this, this);
        getLogger().info("SpyglassDemo enabled for visual verification!");
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!(sender instanceof Player player)) {
            sender.sendMessage("This command must be run by a player.");
            return true;
        }
        String sub = args.length > 0 ? args[0].toLowerCase() : "shop";
        switch (sub) {
            case "shop" -> openShop(player);
            case "scoreboard" -> showScoreboard(player);
            case "hologram" -> spawnHologram(player);
            case "buggy" -> {
                // Intentional unparsed MiniMessage + PlaceholderAPI token for Spyglass lint tests
                player.sendMessage(Component.text("<gradient:red:blue>Welcome %player_name%!</gradient>"));
            }
            default -> player.sendMessage(MM.deserialize("<red>Usage: /spyglassdemo <shop|scoreboard|hologram|buggy></red>"));
        }
        return true;
    }

    private void openShop(Player player) {
        Inventory inv = Bukkit.createInventory(null, 27, SHOP_TITLE);
        ItemStack filler = namedItem(Material.GRAY_STAINED_GLASS_PANE, Component.text(" "), List.of());
        for (int i = 0; i < 27; i++) {
            inv.setItem(i, filler);
        }

        inv.setItem(11, namedItem(
                Material.DIAMOND_SWORD,
                MM.deserialize("<aqua><bold>Solar Blade</bold></aqua>").decoration(TextDecoration.ITALIC, false),
                List.of(
                        MM.deserialize("<gray>Forged in golden fire.</gray>").decoration(TextDecoration.ITALIC, false),
                        Component.empty(),
                        MM.deserialize("<yellow>Price:</yellow> <gold>500 Coins</gold>").decoration(TextDecoration.ITALIC, false),
                        MM.deserialize("<green>Click to purchase!</green>").decoration(TextDecoration.ITALIC, false)
                )
        ));

        inv.setItem(13, namedItem(
                Material.GOLDEN_APPLE,
                MM.deserialize("<gold><bold>Elixir of Swiftness</bold></gold>").decoration(TextDecoration.ITALIC, false),
                List.of(
                        MM.deserialize("<gray>Grants Speed II for 60s.</gray>").decoration(TextDecoration.ITALIC, false),
                        Component.empty(),
                        MM.deserialize("<yellow>Price:</yellow> <gold>150 Coins</gold>").decoration(TextDecoration.ITALIC, false)
                )
        ));

        inv.setItem(15, namedItem(
                Material.BARRIER,
                MM.deserialize("<red><bold>Close Market</bold></red>").decoration(TextDecoration.ITALIC, false),
                List.of(MM.deserialize("<gray>Return to the world.</gray>").decoration(TextDecoration.ITALIC, false))
        ));

        player.openInventory(inv);
    }

    private void showScoreboard(Player player) {
        Scoreboard sb = Bukkit.getScoreboardManager().getNewScoreboard();
        Objective obj = sb.registerNewObjective(
                "spyglass_demo",
                Criteria.DUMMY,
                MM.deserialize("<gradient:#38bdf8:#818cf8><bold>SPYGLASS DEMO</bold></gradient>")
        );
        obj.setDisplaySlot(DisplaySlot.SIDEBAR);
        obj.getScore("§7----------------").setScore(5);
        obj.getScore("§fPlayer: §a" + player.getName()).setScore(4);
        obj.getScore("§fBalance: §61,250 Coins").setScore(3);
        obj.getScore("§fRank: §bBuilder").setScore(2);
        obj.getScore("§7spyglass.local").setScore(1);
        player.setScoreboard(sb);
        player.sendMessage(MM.deserialize("<green>Scoreboard enabled!</green>"));
    }

    private void spawnHologram(Player player) {
        Location loc = player.getEyeLocation().add(player.getLocation().getDirection().multiply(3.0));
        loc.getWorld().spawn(loc, TextDisplay.class, display -> {
            display.text(MM.deserialize(
                    "<gradient:#f59e0b:#fb7185><bold>★ MYTHIC CRATE ★</bold></gradient>\n"
                            + "<gray>Right-click to preview rewards</gray>\n"
                            + "<yellow>3 Keys Available</yellow>"
            ));
            display.setBillboard(Display.Billboard.CENTER);
            display.setBackgroundColor(Color.fromARGB(160, 15, 23, 42));
            display.setShadowed(true);
        });
        player.sendMessage(MM.deserialize("<green>Spawned demo hologram ahead of you.</green>"));
    }

    @EventHandler
    public void onInventoryClick(InventoryClickEvent event) {
        if (!SHOP_TITLE.equals(event.getView().title())) {
            return;
        }
        event.setCancelled(true);
        if (!(event.getWhoClicked() instanceof Player player)) {
            return;
        }
        int slot = event.getRawSlot();
        if (slot == 11) {
            player.closeInventory();
            player.sendMessage(MM.deserialize("<green>Purchased <aqua><bold>Solar Blade</bold></aqua> for <gold>500 Coins</gold>!</green>"));
            player.sendActionBar(MM.deserialize("<gold>-500 Coins</gold> <gray>|</gray> <green>Solar Blade received</green>"));
            player.showTitle(Title.title(
                    MM.deserialize("<aqua><bold>PURCHASED!</bold></aqua>"),
                    MM.deserialize("<gray>Solar Blade added to inventory</gray>"),
                    Title.Times.times(Duration.ofMillis(200), Duration.ofSeconds(2), Duration.ofMillis(400))
            ));
        } else if (slot == 15) {
            player.closeInventory();
            player.sendMessage(Component.text("Market closed.", NamedTextColor.GRAY));
        }
    }

    private static ItemStack namedItem(Material mat, Component name, List<Component> lore) {
        ItemStack stack = new ItemStack(mat);
        ItemMeta meta = stack.getItemMeta();
        if (meta != null) {
            meta.displayName(name);
            if (!lore.isEmpty()) {
                meta.lore(lore);
            }
            stack.setItemMeta(meta);
        }
        return stack;
    }
}
