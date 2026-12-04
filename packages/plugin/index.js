/**
 * Host half of dsh-device-bridge.
 *
 * Registers the `/dsh-device-bridge` route prefix on the shared web server:
 * handshake for peer discovery, the local device list for the Devices page, and
 * (in later milestones) the session bridge.
 */
export { apply, name } from './src/host/index.js'
export const inject = ['webServer', 'sessions', 'sessionPersistence', 'agents']
