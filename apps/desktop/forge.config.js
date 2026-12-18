module.exports = {
  packagerConfig: {
    asar: true,
    appBundleId: 'com.zephyrty.singularity',
    // All runtime dependencies are bundled. Keep sources and test fixtures out.
    ignore: /^\/(?!dist(?:\/|$)|package\.json$)/,
    prune: false
  },
  makers: [
    { name: '@electron-forge/maker-dmg', config: { format: 'UDZO' } },
    { name: '@electron-forge/maker-squirrel', config: { name: 'Singularity' } }
  ]
}
