const { getDefaultConfig } = require('expo/metro-config')

// Metro reads package `exports` by default in SDK 58; this file only exists so the app has one
// obvious place for resolver tweaks. `kuinetic/native` resolves through its `exports` map.
module.exports = getDefaultConfig(__dirname)
