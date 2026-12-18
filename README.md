# Family Wishlist Badge for Millennium 0.1.3

Shows the Steam Family View icon beside games shared by family members on the Steam desktop client's **Store → Wishlist**. It does not mark your own copies, excluded titles or unknown ownership. Hover over the icon to see **In Steam Family library**; the icon has the same accessible label. On purchasable titles it appears just before Add to Cart in the standard Wishlist layout. A badge doesn't guarantee a free copy is available right now.

## Install on your Windows seat

1. In the Steam instance you use, open **Steam → Millennium → Plugins → Browse local files**. If using multiple Punktfunk seats, use the instance in the seat where you want the badge.
2. Exit Steam completely. If you previously copied `local.family-wishlist-badge.star` into this plugins folder, move just that file out first. Both versions have the same plugin ID and should not be installed together. Do not change HLTB.
3. Copy the **entire `local.family-wishlist-badge` folder** into the plugins folder. You should have `plugins/local.family-wishlist-badge/plugin.json` and `plugins/local.family-wishlist-badge/.millennium/Dist/webkit.js`. Do not copy the enclosing ZIP folder or the `source` folder into Steam.
4. Reopen Steam, enable **Family Wishlist Badge** in the Plugins tab, and restart Steam if prompted. Open **Store → Wishlist**.

The release also offers an unsigned STAR for installations that support it. Install either the STAR or the folder, not both. The folder install needs no Node.js or compilation. The plugin has no backend; the separate `assets`, `backend`, and `metadata.json` files seen in other plugins are not needed here. The `.millennium` directory must be kept intact. Disable the plugin in Millennium or remove its folder with Steam closed to uninstall.

## Verification and limitations

The folder matches [Millennium 3.7.0's loose-file loader](https://github.com/SteamClientHomebrew/Millennium/blob/v3.7.0/src/engine/plugin_manager.cc). The build and fixture tests passed. The 0.1.3 layout and hover tooltip were verified in a simulated Wishlist, not in a live signed-in Windows Steam client. If the badge is missing, focus the Wishlist and press **Ctrl+Alt+B** to show the diagnostic panel. It reports whether the Steam session, Wishlist rows, and family data were found, without exposing account IDs. Press the same keys again to hide it.

Uses Steam's existing signed-in Store session and read-only same-origin requests. No API key, credential extraction, telemetry, or third-party calls. Family IDs are kept only in page memory; no account or Wishlist changes are made. The Steam Store's internal interface may change. Big Picture and the Steam Library tab are not supported.

## Build and release

The repository root is a ready-to-install folder-style plugin. Source is in `source/`. Use Node.js 24 to rebuild `.millennium/Dist` and run the fixtures:

    node source/build.mjs
    node source/protocol.mjs
    node source/smoke.mjs

To cut a release, update the version in both `plugin.json` and `millennium.toml`, commit the changes and push a matching `vX.Y.Z` tag. Alternatively, run **Build and release** on `main` with **Publish** enabled. The release workflow checks the generated folder build, runs both tests, then attaches a folder ZIP and a separate unsigned STAR. The ZIP contains only the installable folder; there is no need to build it yourself.
