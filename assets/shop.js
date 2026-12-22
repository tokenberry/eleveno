/* Fulfill Engine store embed (shop.html). The store posts messages to its
   parent page: ["setIframeHeight", px] as its content grows or shrinks, and
   ["iframeScrollUp"] when it changes view, so the visitor is not left looking
   at the bottom of a page that is now short. Adapted from Fulfill Engine's own
   embed snippet, with one addition: messages are only accepted from the store's
   origin, so no other frame can resize or scroll this page. */
(function () {
  'use strict';
  var FRAME_ID = 'fulfillengineiframe';
  var ORIGIN = 'https://app.fulfillengine.com';
  var OFFSET = 0; // px to keep above the frame when scrolling it into view

  window.addEventListener('message', function (e) {
    if (!e || e.origin !== ORIGIN || !e.data || e.data.length < 2) return;
    var frame = document.getElementById(FRAME_ID);
    if (!frame) return;
    var kind = e.data[0], value = e.data[1];
    if (kind === 'setIframeHeight') {
      frame.setAttribute('height', value);
    } else if (kind === 'iframeScrollUp' && frame.getBoundingClientRect().y < OFFSET) {
      window.scrollTo(0, frame.getBoundingClientRect().y + window.scrollY - OFFSET);
    }
  }, false);
})();
