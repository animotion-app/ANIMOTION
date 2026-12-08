'use strict';
/**
 * Where ANIMOTION activates, and the key its licences are signed with (server/activation/README.md, "Build the key in").
 * While HOST or PUBLIC_KEY is empty the licence check is off and the app runs as before: set both once the activation
 * server is live, then every car needs a code.
 */
module.exports = {
    APP: 'animotion',
    HOST: '',              // e.g. 'animotion-activate.yourname.workers.dev'
    SHOP_URL: '',          // where to get a code (the car shows it as a QR code); the server's own page when empty
    PUBLIC_KEY: '',        // the PEM from https://<HOST>/v1/public-key, as one string with \n line breaks
};
