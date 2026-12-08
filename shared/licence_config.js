'use strict';
/**
 * Where ANIMOTION activates, and the key its licences are signed with (server/activation/README.md, "Build the key in").
 * While HOST or PUBLIC_KEY is empty the licence check is off and the app runs as before: set both once the activation
 * server is live, then every car needs a code.
 */
module.exports = {
    APP: 'animotion',
    HOST: 'animotion-activate.abbas-03-aa.workers.dev',
    SHOP_URL: '',          // where to get a code (the car shows it as a QR code); the server's own page when empty
    // from https://<HOST>/v1/public-key (made by the server Dec 8 2026)
    PUBLIC_KEY: '-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEJI3UX4Tk7xWMo6EPjEgE2lTNCyuF\nuha7VFoxMGIolmBDYcs2AN0SX9vowt71ufvBPGWysCt1RYJksdgcPl43ug==\n-----END PUBLIC KEY-----\n',
};
