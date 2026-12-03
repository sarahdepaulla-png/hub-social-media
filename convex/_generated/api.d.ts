/* eslint-disable */
  /**
   * Generated `api` utility.
   *
   * THIS CODE IS AUTOMATICALLY GENERATED.
   *
   * To regenerate, run `npx convex dev`.
   * @module
   */
  
  import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";
  import type * as access from "../access.js";
import type * as agenda from "../agenda.js";
import type * as approvals from "../approvals.js";
import type * as auth from "../auth.js";
import type * as briefings from "../briefings.js";
import type * as calendar from "../calendar.js";
import type * as captions from "../captions.js";
import type * as clients from "../clients.js";
import type * as comments from "../comments.js";
import type * as contents from "../contents.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as feed from "../feed.js";
import type * as http from "../http.js";
import type * as ideas from "../ideas.js";
import type * as imports from "../imports.js";
import type * as instagram from "../instagram.js";
import type * as invites from "../invites.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_adminKey from "../lib/adminKey.js";
import type * as lib_content from "../lib/content.js";
import type * as lib_fetchPreview from "../lib/fetchPreview.js";
import type * as lib_log from "../lib/log.js";
import type * as lib_notify from "../lib/notify.js";
import type * as lib_opportunities from "../lib/opportunities.js";
import type * as lib_preview from "../lib/preview.js";
import type * as lib_push from "../lib/push.js";
import type * as lib_recipients from "../lib/recipients.js";
import type * as lib_revisions from "../lib/revisions.js";
import type * as lib_team from "../lib/team.js";
import type * as mailer from "../mailer.js";
import type * as media from "../media.js";
import type * as notices from "../notices.js";
import type * as notify from "../notify.js";
import type * as opportunities from "../opportunities.js";
import type * as otp from "../otp.js";
import type * as panel from "../panel.js";
import type * as pautas from "../pautas.js";
import type * as plans from "../plans.js";
import type * as presence from "../presence.js";
import type * as previews from "../previews.js";
import type * as profile from "../profile.js";
import type * as push from "../push.js";
import type * as pushSubs from "../pushSubs.js";
import type * as references from "../references.js";
import type * as revisions from "../revisions.js";
import type * as seed from "../seed.js";
import type * as team from "../team.js";
import type * as viewer from "../viewer.js";

  /**
   * A utility for referencing Convex functions in your app's API.
   *
   * Usage:
   * ```js
   * const myFunctionReference = api.myModule.myFunction;
   * ```
   */
  declare const fullApi: ApiFromModules<{
    "access": typeof access,
"agenda": typeof agenda,
"approvals": typeof approvals,
"auth": typeof auth,
"briefings": typeof briefings,
"calendar": typeof calendar,
"captions": typeof captions,
"clients": typeof clients,
"comments": typeof comments,
"contents": typeof contents,
"crons": typeof crons,
"dashboard": typeof dashboard,
"feed": typeof feed,
"http": typeof http,
"ideas": typeof ideas,
"imports": typeof imports,
"instagram": typeof instagram,
"invites": typeof invites,
"lib/access": typeof lib_access,
"lib/adminKey": typeof lib_adminKey,
"lib/content": typeof lib_content,
"lib/fetchPreview": typeof lib_fetchPreview,
"lib/log": typeof lib_log,
"lib/notify": typeof lib_notify,
"lib/opportunities": typeof lib_opportunities,
"lib/preview": typeof lib_preview,
"lib/push": typeof lib_push,
"lib/recipients": typeof lib_recipients,
"lib/revisions": typeof lib_revisions,
"lib/team": typeof lib_team,
"mailer": typeof mailer,
"media": typeof media,
"notices": typeof notices,
"notify": typeof notify,
"opportunities": typeof opportunities,
"otp": typeof otp,
"panel": typeof panel,
"pautas": typeof pautas,
"plans": typeof plans,
"presence": typeof presence,
"previews": typeof previews,
"profile": typeof profile,
"push": typeof push,
"pushSubs": typeof pushSubs,
"references": typeof references,
"revisions": typeof revisions,
"seed": typeof seed,
"team": typeof team,
"viewer": typeof viewer,
  }>;
  export declare const api: FilterApi<typeof fullApi, FunctionReference<any, "public">>;
  export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">>;
  