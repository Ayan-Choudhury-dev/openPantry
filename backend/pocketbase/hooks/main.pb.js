/// <reference path="../pb_data/types.d.ts" />

/**
 * Claiming an account.
 *
 * The web page creates a user with a random password and a short invite code,
 * then shows the code (and a link) instead of a password. The person opens the
 * link, chooses their own password, and the code is burned.
 *
 *   POST /api/openpantry/claim   { code, password }
 *
 * No auth on this route on purpose: the code is the credential, it expires in
 * 24 hours, and it stops existing the moment the account is claimed.
 */

routerAdd("POST", "/api/openpantry/claim", (c) => {
  try {
    // This build exposes `c.bindBody`, not the `c.bind` the docs describe.
    const body = new DynamicModel({ code: "", password: "" });
    c.bindBody(body);
    const code = String(body.code || "").trim().toUpperCase();
    const password = String(body.password || "");

    if (!code) {
      return c.json(400, { message: "Enter the invite code." });
    }
    if (password.length < 8) {
      return c.json(400, { message: "Use at least 8 characters." });
    }

    let user;
    try {
      // Positional params: the JSVM binds {:code} from the argument, not a map.
      // Params are a map here, not a positional value.
      user = $app.findFirstRecordByFilter("users", "invite_code = {:code}", { code: code });
    } catch (notFound) {
      console.error("claim lookup failed:", notFound);
      return c.json(400, { message: "That code is not valid any more." });
    }

    const expires = user.get("invite_expires");
    if (expires) {
      const at = new Date(String(expires)).getTime();
      if (!Number.isNaN(at) && at < Date.now()) {
        return c.json(400, { message: "That code has expired. Ask for a new one." });
      }
    }

    user.set("password", password);
    user.set("passwordConfirm", password);
    user.set("invite_code", "");
    user.set("invite_expires", null);
    $app.save(user);

    return c.json(200, { email: user.get("email") });
  } catch (error) {
    // Without this the caller only ever sees "something went wrong".
    console.error("openpantry claim failed:", error);
    return c.json(500, { message: "Could not set that password. Try again." });
  }
});

/**
 * First-run status + household setup + pairing-code redemption.
 *
 *   GET  /api/openpantry/status  -> { initialized }
 *   POST /api/openpantry/setup   { houseName, name, email, password }
 *   POST /api/openpantry/redeem  { code }
 */

routerAdd("GET", "/api/openpantry/status", (c) => {
  try {
    return c.json(200, { initialized: $app.countRecords("users") > 0 });
  } catch (error) {
    console.error("openpantry status failed:", error);
    return c.json(500, { message: "Could not read server state." });
  }
});

routerAdd("POST", "/api/openpantry/setup", (c) => {
  try {
    const body = new DynamicModel({ houseName: "", name: "", email: "", password: "" });
    c.bindBody(body);

    const houseName = String(body.houseName || "").trim();
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (!houseName) return c.json(400, { message: "Enter a household name." });
    if (!email || email.indexOf("@") < 1) {
      return c.json(400, { message: "Enter your email." });
    }
    if (password.length < 8) {
      return c.json(400, { message: "Use at least 8 characters." });
    }
    if ($app.countRecords("users") > 0) {
      return c.json(409, { message: "This server already has a household. Sign in instead." });
    }

    let result = null;
    $app.runInTransaction((txApp) => {
      if (txApp.countRecords("users") > 0) {
        throw new Error("already-initialized");
      }

      const users = txApp.findCollectionByNameOrId("users");
      const user = new Record(users);
      user.set("email", email);
      user.set("password", password);
      user.set("passwordConfirm", password);
      if (name) user.set("name", name);
      user.set("emailVisibility", true);
      txApp.save(user);

      const houses = txApp.findCollectionByNameOrId("houses");
      const house = new Record(houses);
      const uid = (
        Date.now().toString(36) +
        "-" +
        Math.random().toString(36).slice(2, 10) +
        Math.random().toString(36).slice(2, 10)
      ).slice(0, 48);
      house.set("uid", uid);
      house.set("name", houseName);
      house.set("invite_code", "");
      house.set("owner_id", user.id);
      house.set("image_key", "");
      txApp.save(house);

      result = { email: email, house_id: uid };
    });

    return c.json(200, result);
  } catch (error) {
    const message = String(error);
    if (message.indexOf("already-initialized") >= 0) {
      return c.json(409, { message: "This server already has a household. Sign in instead." });
    }
    console.error("openpantry setup failed:", error);
    return c.json(500, { message: "Could not create the household. Try again." });
  }
});

routerAdd("POST", "/api/openpantry/redeem", (c) => {
  try {
    const body = new DynamicModel({ code: "" });
    c.bindBody(body);
    const code = String(body.code || "").trim().toUpperCase();
    if (code.length !== 6) {
      return c.json(400, { message: "That code is not valid." });
    }

    let row;
    try {
      row = $app.findFirstRecordByFilter("pairing_codes", "code = {:code}", { code: code });
    } catch (notFound) {
      return c.json(400, { message: "That code is not valid any more." });
    }

    const expires = new Date(String(row.get("expires_at"))).getTime();
    if (!Number.isNaN(expires) && expires < Date.now()) {
      try { $app.delete(row); } catch (_) { /* ignore */ }
      return c.json(400, { message: "That code has expired. Ask for a new one." });
    }

    const houseId = String(row.get("house_id") || "");
    if (!houseId) {
      return c.json(400, { message: "That code is not valid any more." });
    }

    $app.delete(row);
    return c.json(200, { house_id: houseId });
  } catch (error) {
    console.error("openpantry redeem failed:", error);
    return c.json(500, { message: "Could not redeem that code. Try again." });
  }
});
