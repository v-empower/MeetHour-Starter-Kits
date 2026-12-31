// The embedded Meet Hour meeting: the External API script (join.scriptUrl, loaded once with the API key) and the
// options it is started with. The join token already carries the kit's Conference UI / Config Settings; the same
// values here cover the embed: the toolbar goes in configOverwrite.toolbarButtons (the conference drops
// interfaceConfigOverwrite.TOOLBAR_BUTTONS from an iframe; sending it too is harmless) and join.conference.config is
// the rest of configOverwrite.

let scriptPromise = null;

/** {scriptUrl}?apiKey=... */
export function scriptSrc(join) {
  return `${join.scriptUrl}${join.scriptUrl.includes('?') ? '&' : '?'}apiKey=${encodeURIComponent(join.apiKey || '')}`;
}

/** Load the External API script once; resolves with window.MeetHourExternalAPI. */
export function loadExternalApi(join) {
  if (window.MeetHourExternalAPI) return Promise.resolve(window.MeetHourExternalAPI);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.async = true;
      script.src = scriptSrc(join);
      script.onload = () => (window.MeetHourExternalAPI ? resolve(window.MeetHourExternalAPI) : reject(new Error('The Meet Hour meeting script did not start.')));
      script.onerror = () => { scriptPromise = null; reject(new Error(`The Meet Hour meeting script could not be loaded (${join.scriptUrl}).`)); };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

/** The options for new MeetHourExternalAPI(join.domain, options). */
export function embedOptions(join, parentNode) {
  const conference = join.conference || {};
  return {
    roomName: join.meetingId,
    jwt: join.jwt,
    pcode: join.passcode,
    apiKey: join.apiKey,
    parentNode,
    userInfo: { displayName: join.displayName },
    configOverwrite: { disableInviteFunctions: true, ...(conference.config || {}), toolbarButtons: conference.toolbar },
    interfaceConfigOverwrite: { DISABLE_TOURS: true, TOOLBAR_BUTTONS: conference.toolbar },
  };
}
