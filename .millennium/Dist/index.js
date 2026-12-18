(() => {
  const id = "local.family-wishlist-badge";
  const entry = (window.PLUGIN_LIST ??= {})[id] ??= {};
  entry.default = function main() {};
  entry.__millennium_internal_plugin_name_do_not_use_or_change__ = id;
  if (typeof MILLENNIUM_BACKEND_IPC !== 'undefined') {
    MILLENNIUM_BACKEND_IPC.postMessage(1, { pluginName: id });
  }
})();
