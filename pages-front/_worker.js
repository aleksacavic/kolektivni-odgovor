// kolektivni-odgovor.pages.dev: a thin front for the kolektivni-odgovor Worker, so the public link has
// no account name in it. Every request is handed to the Worker unchanged (service binding APP); the
// Worker does all the work, including the security headers and the Access check on /admin.
export default {
  fetch(request, env) {
    return env.APP.fetch(request);
  },
};
