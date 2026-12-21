module.exports = {
  preset: 'react-native',
  testTimeout: 15000,
  moduleNameMapper: {
    '^@dr\\.pogodin/react-native-fs$':
      '<rootDir>/__mocks__/@dr.pogodin/react-native-fs.ts',
    '^@react-native-community/netinfo$':
      '<rootDir>/__mocks__/@react-native-community/netinfo.ts',
    '^react-native-keychain$':
      '<rootDir>/__mocks__/react-native-keychain.ts',
    '^react-native-video$':
      '<rootDir>/__mocks__/react-native-video.tsx',
  },
};
