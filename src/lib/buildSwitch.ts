/** "Build with us" is one server switch (BUILD_WITH_US, server/build-switch.mjs). The server marks every page it sends while it is on. */
export const buildOn = () => typeof document !== 'undefined' && !!document.querySelector('meta[name="build-with-us"]')
export const BUILD_PATH = '/build-with-us'
