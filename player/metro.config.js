const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');
const exclusionList = require('metro-config/src/defaults/exclusionList');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
  resolver: {
    blockList: exclusionList([
      /\/android\/app\/\.cxx\/.*/,
      /\/android\/app\/build\/.*/,
      /\/android\/build\/.*/,
      /\/android\/\.gradle\/.*/,
      /\/node_modules\/@react-native\/gradle-plugin\/.*\/build\/.*/,
    ]),
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
