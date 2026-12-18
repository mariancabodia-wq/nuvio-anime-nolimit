var BASE_URL = 'https://anime-nolimit.ro';
var UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
var CACHE_TTL_MS = 30 * 60 * 1000;

var _azCache = {};
var _alCache = {};
var _cmCache = {};
var _matchCache = {};

function cacheGet(store, key) {
  var entry = store[key];
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    delete store[key];
    return null;
  }
  return entry.val;
}

function cacheSet(store, key, val, maxKeys) {
  var keys = Object.keys(store);
  if (keys.length >= maxKeys) {
    delete store[keys[0]];
  }
  store[key] = { val: val, ts: Date.now() };
}

function decodeBase64(input) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var str = String(input || '').replace(/[^A-Za-z0-9+/=]/g, '');
  var out = '';
  var i = 0;
  while (i < str.length) {
    var c1 = str.charAt(i++);
    var c2 = str.charAt(i++);
    var c3 = str.charAt(i++);
    var c4 = str.charAt(i++);
    if (!c1 || !c2) break;
    var e1 = chars.indexOf(c1);
    var e2 = chars.indexOf(c2);
    if (e1 < 0 || e2 < 0) break;
    var e3 = (!c3 || c3 === '=') ? 64 : chars.indexOf(c3);
    var e4 = (!c4 || c4 === '=') ? 64 : chars.indexOf(c4);
    out += String.fromCharCode((e1 << 2) | (e2 >> 4));
    if (e3 >= 0 && e3 !== 64) {
      out += String.fromCharCode(((e2 & 15) << 4) | (e3 >> 2));
      if (e4 >= 0 && e4 !== 64) {
        out += String.fromCharCode(((e3 & 3) << 6) | e4);
      }
    }
  }
  return out;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#0*38;/g, '&')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&#8211;/g, '-')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeText(str) {
  return decodeHtmlEntities(str)
    .toLowerCase()
    .replace(/[ăâàáä]/g, 'a')
    .replace(/[îìíï]/g, 'i')
    .replace(/[șş]/g, 's')
    .replace(/[țţ]/g, 't')
    .replace(/[èéêë]/g, 'e')
    .replace(/[òóôö]/g, 'o')
    .replace(/[ùúûü]/g, 'u')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}

function anlLog(msg) {
  if (typeof console !== 'undefined' && console && typeof console.log === 'function') {
    console.log('[ANL] ' + msg);
  }
}

function httpRequest(url, method, extraHeaders, bodyStr) {
  var headers = { 'User-Agent': UA };
  if (extraHeaders) {
    for (var k in extraHeaders) {
      if (Object.prototype.hasOwnProperty.call(extraHeaders, k)) headers[k] = extraHeaders[k];
    }
  }
  var opts = { method: method || 'GET', headers: headers };
  if (bodyStr !== undefined && bodyStr !== null) opts.body = bodyStr;
  return Promise.resolve().then(function () {
    return fetch(url, opts);
  }).then(function (res) {
    if (!res) throw new Error('Empty response for ' + url);
    var status = typeof res.status === 'number' ? res.status : (res.ok ? 200 : 0);
    if (res.ok === false || status >= 400) {
      anlLog('HTTP ' + status + ' ' + url.slice(0, 70));
      throw new Error('HTTP ' + status + ' for ' + url);
    }
    return res.text();
  });
}

function httpGet(url, extraHeaders) {
  return httpRequest(url, 'GET', extraHeaders, null);
}

function httpPostJson(url, bodyObj) {
  return httpRequest(url, 'POST', {
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  }, JSON.stringify(bodyObj));
}

function getOrigin(url) {
  var m = String(url || '').match(/^(https?:\/\/[^\/]+)/i);
  return m ? m[1] : '';
}

var _armCache = {};

var STATIC_OFFSETS = {
  '37854': {
    1:0,2:8,3:30,4:47,5:60,6:69,7:91,8:130,9:143,10:195,
    11:226,12:325,13:381,14:481,15:516,16:578,17:628,18:746,
    19:779,20:877,21:891,22:1085,23:1155
  }
};
function getStaticAbsEp(id, s, e) {
  var m = STATIC_OFFSETS[String(id)];
  if (!m || s <= 1 || m[s] === undefined) return null;
  var next = m[s + 1] !== undefined ? (m[s + 1] - m[s]) : 300;
  return (e >= 1 && e <= next) ? m[s] + e : (e > next ? e : null);
}

function getArmData(tmdbId, mediaType) {
  var key = tmdbId + '|' + mediaType;
  var cached = cacheGet(_armCache, key);
  if (cached) return Promise.resolve(cached);
  var url = 'https://arm.haglund.dev/api/v2/themoviedb?id=' + encodeURIComponent(tmdbId);
  return httpGet(url, { 'Accept': 'application/json' }).then(function (raw) {
    var arr = JSON.parse(raw);
    if (!arr || !arr.length) return null;
    var pick = null;
    for (var i = 0; i < arr.length; i++) {
      var it = arr[i];
      if (!it) continue;
      var mt = String(it.media || '').toUpperCase();
      if (mediaType === 'movie' && mt === 'MOVIE') { pick = it; break; }
      if (mediaType === 'tv' && mt !== 'MOVIE') { pick = it; break; }
    }
    if (!pick) return null;
    var out = {
      alId: pick.anilist ? parseInt(pick.anilist, 10) : null,
      malId: pick.myanimelist ? parseInt(pick.myanimelist, 10) : null,
      imdbId: pick.imdb || null
    };
    cacheSet(_armCache, key, out, 8);
    return out;
  }).catch(function () { return null; });
}

function findWatchUrlViaEpisodeSearch(queries, epNum) {
  var allowed = {};
  for (var a = 0; a < queries.length; a++) {
    var nq = normalizeText(queries[a]);
    if (nq.length >= 3) allowed[nq] = true;
  }
  function step(idx) {
    if (idx >= queries.length || idx >= 3) return Promise.resolve(null);
    var u = BASE_URL + '/wp-json/wp/v2/search?search=' + encodeURIComponent(queries[idx] + ' ep ' + epNum) + '&subtype=episode&per_page=10';
    return httpGet(u, { 'Accept': 'application/json' }).then(function (raw) {
      var list = JSON.parse(raw);
      if (!list || !list.length) return null;
      for (var i = 0; i < list.length; i++) {
        var href = list[i] && list[i].url ? String(list[i].url) : '';
        var m = href.match(/\/watch\/([^\/]+)-(?:ep|episod|episodul)-0*(\d+)\/?$/i);
        if (!m || parseInt(m[2], 10) !== epNum) continue;
        var pNorm = normalizeText(m[1]);
        if (/\b(?:film|movie|ova|colectie|collection)\b/.test(pNorm)) continue;
        if (allowed[pNorm]) return href;
      }
      return null;
    }).catch(function () { return null; }).then(function (f) {
      return f || step(idx + 1);
    });
  }
  return step(0);
}

function getAniZipData(tmdbId, mediaType) {
  var cacheKey = tmdbId + '|' + mediaType;
  var cached = cacheGet(_azCache, cacheKey);
  if (cached) return Promise.resolve(cached);

  var url = 'https://api.ani.zip/mappings?themoviedb_id=' + encodeURIComponent(tmdbId);
  return httpGet(url, { 'Accept': 'application/json' }).then(function (raw) {
    var data = JSON.parse(raw);
    if (!data || !data.titles) return null;
    var mappings = data.mappings || {};
    var mType = String(mappings.type || '').toUpperCase();
    if (mediaType === 'movie' && mType === 'TV') return null;
    if (mediaType === 'tv' && mType === 'MOVIE') return null;
    var out = {
      titles: data.titles,
      malId: mappings.mal_id ? parseInt(mappings.mal_id, 10) : null,
      alId: mappings.anilist_id ? parseInt(mappings.anilist_id, 10) : null,
      imdbId: mappings.imdb_id || null,
      episodes: data.episodes || {},
      episodeCount: data.episodeCount || 0
    };
    cacheSet(_azCache, cacheKey, out, 3);
    return out;
  }).catch(function () {
    return null;
  });
}

function isTvFormat(fmt) {
  return fmt === 'TV' || fmt === 'TV_SHORT' || fmt === 'ONA';
}

function fetchAniListNode(alId) {
  var query = 'query($id:Int){Media(id:$id,type:ANIME){id idMal format episodes title{romaji english} relations{edges{relationType node{id idMal type format episodes title{romaji english}}}}}}';
  return httpPostJson('https://graphql.anilist.co', {
    query: query,
    variables: { id: alId }
  }).then(function (raw) {
    var parsed = JSON.parse(raw);
    return parsed && parsed.data && parsed.data.Media ? parsed.data.Media : null;
  }).catch(function () {
    return null;
  });
}

function pickNextSequelNode(mediaNode, visited) {
  var rels = mediaNode && mediaNode.relations && mediaNode.relations.edges;
  if (!rels || !rels.length) return null;
  var tvCand = null;
  var movieCand = null;
  for (var i = 0; i < rels.length; i++) {
    var edge = rels[i];
    if (!edge || edge.relationType !== 'SEQUEL' || !edge.node) continue;
    var n = edge.node;
    if (n.type !== 'ANIME' || !n.id || visited[n.id]) continue;
    if (isTvFormat(n.format)) {
      if (!tvCand || (n.format === 'TV' && tvCand.format !== 'TV')) {
        tvCand = n;
      }
    } else if (n.format === 'MOVIE' && !movieCand) {
      movieCand = n;
    }
  }
  return tvCand || movieCand;
}

function getAniListChain(alId, maxTvEntries) {
  if (!alId) return Promise.resolve([]);
  var cacheKey = String(alId) + '|' + (maxTvEntries > 1 ? 'full' : 'one');
  var cached = cacheGet(_alCache, cacheKey);
  if (cached) return Promise.resolve(cached);

  var chain = [];
  var visited = {};
  var cursor = 1;
  var hops = 0;
  var maxHops = maxTvEntries > 1 ? 8 : 1;

  function step(currentId) {
    if (!currentId || visited[currentId] || hops >= maxHops || chain.length >= maxTvEntries) {
      cacheSet(_alCache, cacheKey, chain, 8);
      return Promise.resolve(chain);
    }
    visited[currentId] = true;
    hops++;
    return fetchAniListNode(currentId).then(function (media) {
      if (!media) {
        cacheSet(_alCache, cacheKey, chain, 8);
        return chain;
      }
      var shouldAdd = isTvFormat(media.format) || (maxTvEntries === 1 && chain.length === 0);
      if (shouldAdd) {
        var epCount = (media.episodes && media.episodes > 0) ? parseInt(media.episodes, 10) : null;
        var entry = {
          alId: media.id,
          malId: media.idMal ? parseInt(media.idMal, 10) : null,
          romaji: (media.title && media.title.romaji) || '',
          english: (media.title && media.title.english) || '',
          episodes: epCount,
          startAbs: cursor,
          endAbs: epCount ? (cursor + epCount - 1) : 999999
        };
        chain.push(entry);
        if (epCount) {
          cursor += epCount;
        } else if (maxTvEntries > 1) {
          cacheSet(_alCache, cacheKey, chain, 8);
          return chain;
        }
      }
      if (chain.length >= maxTvEntries || hops >= maxHops) {
        cacheSet(_alCache, cacheKey, chain, 8);
        return chain;
      }
      var nextNode = pickNextSequelNode(media, visited);
      if (!nextNode) {
        cacheSet(_alCache, cacheKey, chain, 8);
        return chain;
      }
      return step(nextNode.id);
    });
  }

  return step(alId);
}

function getCinemetaSummary(imdbId) {
  if (!imdbId) return Promise.resolve(null);
  var cached = cacheGet(_cmCache, imdbId);
  if (cached) return Promise.resolve(cached);

  var url = 'https://v3-cinemeta.strem.io/meta/series/' + encodeURIComponent(imdbId) + '.json';
  return httpGet(url, { 'Accept': 'application/json' }).then(function (raw) {
    var data = JSON.parse(raw);
    var videos = (data && data.meta && data.meta.videos) || [];
    var counts = {};
    var firstEp = {};
    for (var i = 0; i < videos.length; i++) {
      var v = videos[i];
      if (!v) continue;
      var s = parseInt(v.season, 10);
      var e = parseInt(v.episode, 10);
      if (isNaN(s) || s <= 0) continue;
      counts[s] = (counts[s] || 0) + 1;
      if (!isNaN(e) && (firstEp[s] === undefined || e < firstEp[s])) {
        firstEp[s] = e;
      }
    }
    var summary = { counts: counts, firstEp: firstEp };
    cacheSet(_cmCache, imdbId, summary, 6);
    return summary;
  }).catch(function () {
    return null;
  });
}

function lookupAniZipEpisode(azData, seasonNum, episodeNum) {
  var res = { absEp: null, relEp: null };
  if (!azData || !azData.episodes) return res;
  var eps = azData.episodes;
  var keys = Object.keys(eps);
  var i, ep, s, e, a;

  for (i = 0; i < keys.length; i++) {
    ep = eps[keys[i]];
    if (!ep) continue;
    s = parseInt(ep.seasonNumber, 10);
    e = parseInt(ep.episodeNumber, 10);
    a = parseInt(ep.absoluteEpisodeNumber, 10);
    if (s === seasonNum && e === episodeNum) {
      res.relEp = !isNaN(e) ? e : episodeNum;
      res.absEp = !isNaN(a) ? a : (parseInt(keys[i], 10) || null);
      return res;
    }
  }

  for (i = 0; i < keys.length; i++) {
    ep = eps[keys[i]];
    if (!ep) continue;
    s = parseInt(ep.seasonNumber, 10);
    e = parseInt(ep.episodeNumber, 10);
    a = parseInt(ep.absoluteEpisodeNumber, 10);
    if (a === episodeNum && (isNaN(s) || s === seasonNum || seasonNum <= 1)) {
      res.absEp = a;
      res.relEp = !isNaN(e) ? e : null;
      return res;
    }
  }

  return res;
}

function resolveEpisodeTarget(azData, epInfo, cmData, alChain, mediaType, seasonNum, episodeNum) {
  var baseEntry = alChain.length > 0 ? alChain[0] : null;
  var baseMalId = (baseEntry && baseEntry.malId) || azData.malId || null;
  var allMalIds = {};
  if (baseMalId) allMalIds[baseMalId] = true;
  for (var i = 0; i < alChain.length; i++) {
    if (alChain[i].malId) allMalIds[alChain[i].malId] = true;
  }

  if (mediaType === 'movie' || seasonNum <= 1) {
    return {
      targetAbs: episodeNum,
      targetRelEp: episodeNum,
      targetMalId: baseMalId,
      baseMalId: baseMalId,
      allMalIds: allMalIds,
      chainEntry: baseEntry,
      baseEntry: baseEntry
    };
  }

  var targetAbs = null;
  if (epInfo.absEp) {
    targetAbs = epInfo.absEp;
  } else if (cmData && cmData.counts && cmData.counts[seasonNum]) {
    var sFirst = cmData.firstEp[seasonNum];
    var sCount = cmData.counts[seasonNum];
    var before = 0;
    for (var s = 1; s < seasonNum; s++) {
      before += cmData.counts[s] || 0;
    }
    if (sFirst !== undefined && sFirst > 1 && episodeNum >= sFirst) {
      targetAbs = episodeNum;
    } else if (episodeNum >= 1 && episodeNum <= sCount) {
      targetAbs = before + episodeNum;
    } else if (episodeNum > sCount && episodeNum <= before + sCount + 50) {
      targetAbs = episodeNum;
    }
  }

  if (targetAbs === null && alChain.length >= seasonNum) {
    targetAbs = alChain[seasonNum - 1].startAbs + episodeNum - 1;
  }
  if (targetAbs === null && episodeNum >= 50) {
    targetAbs = episodeNum;
  }

  var chainEntry = null;
  if (targetAbs !== null) {
    for (var c = 0; c < alChain.length; c++) {
      if (targetAbs >= alChain[c].startAbs && targetAbs <= alChain[c].endAbs) {
        chainEntry = alChain[c];
        break;
      }
    }
  }
  if (!chainEntry && alChain.length >= seasonNum) {
    chainEntry = alChain[seasonNum - 1];
  }

  var targetRelEp = episodeNum;
  if (chainEntry && targetAbs !== null && targetAbs >= chainEntry.startAbs) {
    targetRelEp = targetAbs - chainEntry.startAbs + 1;
  } else if (epInfo.relEp) {
    targetRelEp = epInfo.relEp;
  }

  return {
    targetAbs: targetAbs,
    targetRelEp: targetRelEp,
    targetMalId: (chainEntry && chainEntry.malId) || null,
    baseMalId: baseMalId,
    allMalIds: allMalIds,
    chainEntry: chainEntry,
    baseEntry: baseEntry
  };
}

function buildSearchQueries(azTitles, target, seasonNum) {
  var list = [];
  var seen = {};
  function add(q) {
    var clean = decodeHtmlEntities(q).replace(/[:–—]/g, ' ').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (!clean) return;
    var norm = normalizeText(clean);
    if (norm.length < 3 || seen[norm]) return;
    seen[norm] = true;
    list.push(clean);
  }
  function addWithSplits(rawTitle) {
    if (!rawTitle) return;
    var cleaned = String(rawTitle).replace(/\s*\(TV\)\s*$/i, '').replace(/\s+TV$/i, '');
    add(cleaned);
    var parts = cleaned.split(/\s*(?::|\s[-–—]\s)\s*/);
    if (parts.length > 1) {
      add(parts[0]);
      add(parts[parts.length - 1]);
    }
  }

  if (seasonNum > 1 && target.chainEntry && target.chainEntry !== target.baseEntry) {
    addWithSplits(target.chainEntry.romaji);
    addWithSplits(target.chainEntry.english);
  }
  if (target.baseEntry) {
    addWithSplits(target.baseEntry.romaji);
    addWithSplits(target.baseEntry.english);
  }
  addWithSplits(azTitles.en);
  addWithSplits(azTitles['x-jat']);
  addWithSplits(azTitles.ro);
  return list.slice(0, 6);
}

function toRoman(num) {
  var map = {
    2: 'ii', 3: 'iii', 4: 'iv', 5: 'v',
    6: 'vi', 7: 'vii', 8: 'viii', 9: 'ix', 10: 'x'
  };
  return map[num] || null;
}

function isSeasonCandidate(url, title, seasonNum) {
  if (seasonNum <= 1) return false;
  var target = String(url || '') + ' ' + String(title || '');
  var seasonRe = new RegExp(
    '(?:season|sezonul?|sez\\.?|part(?:ea)?|cour|\\bs)[\\s_\\-]*0*' + seasonNum + '\\b' +
    '|\\b0*' + seasonNum + '(?:nd|rd|th)\\s+season\\b',
    'i'
  );
  if (seasonRe.test(target)) return true;
  var roman = toRoman(seasonNum);
  if (roman) {
    var romanRe = new RegExp('(?:\\s|-|_)' + roman + '(?:\\s|$|:|-|/)', 'i');
    if (romanRe.test(target)) return true;
  }
  return false;
}

function getSlugFromAnimeUrl(url) {
  var m = String(url || '').match(/\/anime\/([^\/]+)\/?$/i);
  return m ? m[1] : '';
}

function scoreKeywordOverlap(candNorm, targetTitle) {
  var tNorm = normalizeText(targetTitle);
  if (!tNorm) return 0;
  var parts = tNorm.split(' ');
  var hits = 0;
  for (var i = 0; i < parts.length; i++) {
    if (parts[i].length >= 4 && candNorm.indexOf(parts[i]) !== -1) {
      hits++;
    }
  }
  return hits * 15;
}

function searchAnimeUrls(query, baseQueries, target, seasonNum, mediaType) {
  var cleanQuery = String(query || '').replace(/[:–—]/g, ' ').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
  var url = BASE_URL + '/wp-json/wp/v2/search?search=' + encodeURIComponent(cleanQuery) + '&subtype=anime&per_page=20';
  var normBases = [];
  for (var b = 0; b < baseQueries.length; b++) {
    normBases.push(normalizeText(baseQueries[b]));
  }
  var arcHint = (seasonNum > 1 && target.chainEntry && target.chainEntry !== target.baseEntry)
    ? (target.chainEntry.romaji || target.chainEntry.english || '')
    : '';

  return httpGet(url, { 'Accept': 'application/json' }).then(function (raw) {
    var list = JSON.parse(raw);
    if (!list || !list.length) return [];
    var items = [];
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      if (!entry || !entry.url || entry.url.indexOf('/anime/') === -1) continue;
      var normTitle = normalizeText(entry.title || '');
      var normSlug = normalizeText(getSlugFromAnimeUrl(entry.url));
      var score = 0;
      for (var j = 0; j < normBases.length; j++) {
        var nb = normBases[j];
        if (!nb) continue;
        if (normTitle === nb && score < 100) score = 100;
        else if (normTitle.indexOf(nb) === 0 && score < 60) score = 60;
        else if (normTitle.indexOf(nb) !== -1 && score < 30) score = 30;
      }
      if (mediaType === 'tv') {
        if (seasonNum > 1) {
          if (arcHint) {
            score += scoreKeywordOverlap(normTitle + ' ' + normSlug, arcHint);
          }
          if (isSeasonCandidate(entry.url, entry.title, seasonNum)) {
            score += 80;
          }
        }
        if (/colectie|collection|film|movie|\bova\b|infinity castle|mugenjou/.test(normTitle + ' ' + normSlug)) {
          score -= 60;
        }
      } else {
        if (/film|movie/.test(normTitle)) score += 30;
        if (/colectie|collection/.test(normTitle)) score -= 30;
      }
      items.push({ url: entry.url, title: entry.title || '', score: score, len: entry.url.length });
    }
    items.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.len - b.len;
    });
    return items;
  }).catch(function () {
    return [];
  });
}

function parseWatchEpisodes(animeHtml, animeSlug) {
  var slugMap = {};
  var slugList = [];
  var slugCount = 0;
  var allMap = {};
  var allList = [];
  var seen = {};
  var slugEpRe = animeSlug
    ? new RegExp('/watch/' + escapeRegex(animeSlug) + '-(?:ep|episod|episodul)-0*(\\d+)/?$', 'i')
    : null;
  var slugPathRe = animeSlug
    ? new RegExp('/watch/' + escapeRegex(animeSlug) + '(?:-|/|$)', 'i')
    : null;
  var re = /href=["']((?:https?:\/\/anime-nolimit\.ro)?\/watch\/[^"']+)["']/gi;
  var m;

  while ((m = re.exec(animeHtml)) !== null) {
    var href = m[1];
    if (href.charAt(0) === '/') href = BASE_URL + href;
    if (/\/watch\/?$/i.test(href)) continue;
    if (seen[href]) continue;
    seen[href] = true;
    allList.push(href);

    if (slugPathRe && slugPathRe.test(href)) {
      slugList.push(href);
    }
    if (slugEpRe) {
      var sm = href.match(slugEpRe);
      if (sm) {
        var sn = parseInt(sm[1], 10);
        if (!isNaN(sn) && !slugMap[sn]) {
          slugMap[sn] = href;
          slugCount++;
        }
      }
    }
    var em = href.match(/-ep-0*(\d+)\/?$/i) || href.match(/-episod(?:ul)?-0*(\d+)\/?$/i);
    if (em) {
      var n = parseInt(em[1], 10);
      if (!isNaN(n) && !allMap[n]) {
        allMap[n] = href;
      }
    }
  }

  return {
    map: slugCount > 0 ? slugMap : allMap,
    list: slugList.length > 0 ? slugList : allList
  };
}

function extractPageMalId(html) {
  var m = html.match(/href=["']https?:\/\/(?:www\.)?myanimelist\.net\/anime\/(\d+)/i);
  return m ? parseInt(m[1], 10) : null;
}

function checkCandidatesSequentially(list, idx, tmdbRe, target, mediaType, seasonNum, episodeNum, fallbackRef) {
  if (idx >= list.length) {
    return Promise.resolve(null);
  }
  var cand = list[idx];
  return httpGet(cand.url).then(function (html) {
    var hasTmdb = tmdbRe.test(html);
    var pageMalId = extractPageMalId(html);
    var matchesTargetMal = target.targetMalId && pageMalId === target.targetMalId;
    var matchesBaseMal = target.baseMalId && pageMalId === target.baseMalId;
    var matchesAnyChainMal = pageMalId && target.allMalIds[pageMalId];

    if (!hasTmdb && !matchesTargetMal && !matchesBaseMal && !matchesAnyChainMal) {
      return null;
    }

    var slug = getSlugFromAnimeUrl(cand.url);
    var parsed = parseWatchEpisodes(html, slug);

    if (mediaType === 'movie') {
      if (hasTmdb || matchesBaseMal) {
        return { url: cand.url, title: cand.title, slug: slug, parsed: parsed, malId: pageMalId, isUnified: false, isExactMal: true };
      }
      return null;
    }

    if (seasonNum <= 1) {
      if (matchesBaseMal || (hasTmdb && !/-(?:season|sezonul?)-0*[2-9]|-ii\b/i.test(slug))) {
        if (parsed.map[episodeNum] || parsed.list.length > 0) {
          return { url: cand.url, title: cand.title, slug: slug, parsed: parsed, malId: pageMalId, isUnified: false, isExactMal: Boolean(matchesBaseMal) };
        }
      }
      if (!fallbackRef.best && hasTmdb && (parsed.map[episodeNum] || parsed.list.length > 0)) {
        fallbackRef.best = { url: cand.url, title: cand.title, slug: slug, parsed: parsed, malId: pageMalId, isUnified: false, isExactMal: false };
      }
      return null;
    }

    if ((hasTmdb || matchesBaseMal) && target.targetAbs !== null && parsed.map[target.targetAbs]) {
      return { url: cand.url, title: cand.title, slug: slug, parsed: parsed, malId: pageMalId, isUnified: true, isExactMal: Boolean(matchesTargetMal) };
    }

    if (matchesTargetMal && (parsed.map[target.targetRelEp] || parsed.map[episodeNum])) {
      return { url: cand.url, title: cand.title, slug: slug, parsed: parsed, malId: pageMalId, isUnified: false, isExactMal: true };
    }

    if ((hasTmdb || matchesAnyChainMal) && isSeasonCandidate(cand.url, cand.title, seasonNum)) {
      if (parsed.map[target.targetRelEp] || parsed.map[episodeNum]) {
        if (!fallbackRef.best) {
          fallbackRef.best = { url: cand.url, title: cand.title, slug: slug, parsed: parsed, malId: pageMalId, isUnified: false, isExactMal: false };
        }
      }
    }

    return null;
  }).catch(function () {
    return null;
  }).then(function (found) {
    if (found) return found;
    return checkCandidatesSequentially(list, idx + 1, tmdbRe, target, mediaType, seasonNum, episodeNum, fallbackRef);
  });
}

function findMatchingAnime(queries, tmdbId, target, mediaType, seasonNum, episodeNum) {
  var kind = mediaType === 'movie' ? 'movie' : 'tv';
  var tmdbRe = new RegExp('themoviedb\\.org\\/' + kind + '\\/' + escapeRegex(tmdbId) + '(?:[/\"\\x27?&#]|$)', 'i');

  var qList = queries.slice();
  if (seasonNum > 1 && mediaType !== 'movie' && qList.length > 0) {
    qList.push(qList[0] + ' ' + seasonNum);
  }

  var seenUrls = {};
  var fallbackRef = { best: null };

  function nextQuery(qIdx) {
    if (qIdx >= qList.length) {
      return Promise.resolve(fallbackRef.best);
    }
    return searchAnimeUrls(qList[qIdx], queries, target, seasonNum, mediaType).then(function (cands) {
      var fresh = [];
      for (var i = 0; i < cands.length; i++) {
        if (!seenUrls[cands[i].url]) {
          seenUrls[cands[i].url] = true;
          fresh.push(cands[i]);
        }
      }
      fresh = fresh.slice(0, 10);
      if (!fresh.length) return null;
      return checkCandidatesSequentially(fresh, 0, tmdbRe, target, mediaType, seasonNum, episodeNum, fallbackRef);
    }).catch(function () {
      return null;
    }).then(function (found) {
      if (found) return found;
      return nextQuery(qIdx + 1);
    });
  }

  return nextQuery(0);
}

function resolveUrlFromMatch(matchObj, mediaType, seasonNum, episodeNum, target) {
  var parsed = matchObj.parsed;
  if (mediaType === 'movie') {
    return parsed.map[1] || parsed.list[0] || null;
  }
  if (seasonNum <= 1) {
    return parsed.map[episodeNum] || (target.targetAbs ? parsed.map[target.targetAbs] : null) || null;
  }
  if (matchObj.isUnified && target.targetAbs !== null && parsed.map[target.targetAbs]) {
    return parsed.map[target.targetAbs];
  }
  if (target.targetRelEp && parsed.map[target.targetRelEp]) {
    return parsed.map[target.targetRelEp];
  }
  if (parsed.map[episodeNum]) {
    return parsed.map[episodeNum];
  }
  return null;
}

function detectPageQuality(epHtml) {
  var m = epHtml.match(/>\s*(2160p|1080p|720p|480p|360p|4K)\s*</i);
  return m ? m[1] : 'HD';
}

function collectEmbedUrls(epHtml) {
  var found = {};
  var urls = [];
  function add(u) {
    if (!u) return;
    var clean = decodeHtmlEntities(u).replace(/\\\//g, '/').split(/["'<>\s]/)[0];
    if (!/^https?:\/\//i.test(clean)) return;
    if (/mp4upload\.com\/(?!embed-)([a-z0-9]+)\.html/i.test(clean)) {
      clean = clean.replace(/mp4upload\.com\/([a-z0-9]+)\.html/i, 'mp4upload.com/embed-$1.html');
    }
    var key = clean.toLowerCase().replace('://www.', '://');
    if (!found[key]) {
      found[key] = true;
      urls.push(clean);
    }
  }

  var b64Re = /aHR0c[A-Za-z0-9+/=]{12,}/g;
  var m;
  while ((m = b64Re.exec(epHtml)) !== null) {
    add(decodeBase64(m[0]));
  }

  var plainRe = /https?:\/\/(?:www\.)?(?:vidmoly\.[a-z]+\/embed-[^"'<>\s\\]+|mp4upload\.com\/(?:embed-)?[a-z0-9]+\.html|sendvid\.com\/embed\/[^"'<>\s\\]+)/gi;
  while ((m = plainRe.exec(epHtml)) !== null) {
    add(m[0]);
  }

  return urls;
}

function extractVidMoly(embedUrl, qualityLabel) {
  var origin = getOrigin(embedUrl) || 'https://vidmoly.biz';
  return httpGet(embedUrl, {
    'Referer': BASE_URL + '/',
    'Sec-Fetch-Dest': 'iframe'
  }).then(function (html) {
    var m = html.match(/sources\s*:\s*\[\s*\{\s*(?:file|src)\s*:\s*['"]([^'"]+\.m3u8[^'"]*)['"]/i) ||
            html.match(/['"](https?:\/\/[^'"]+\.m3u8[^'"]*)['"]/i);
    if (!m) return null;
    return {
      name: 'AnimeNoLimit • VidMoly',
      title: 'VidMoly • ' + qualityLabel + ' • RO Sub',
      description: 'VidMoly • ' + qualityLabel + ' • RO Sub',
      url: decodeHtmlEntities(m[1]),
      quality: qualityLabel,
      headers: {
        'Referer': origin + '/',
        'User-Agent': UA
      }
    };
  }).catch(function () { return null; });
}

function extractMp4Upload(embedUrl, qualityLabel) {
  var target = embedUrl;
  if (/mp4upload\.com\/(?!embed-)([a-z0-9]+)\.html/i.test(target)) {
    target = target.replace(/mp4upload\.com\/([a-z0-9]+)\.html/i, 'mp4upload.com/embed-$1.html');
  }
  return httpGet(target, { 'Referer': BASE_URL + '/' }).then(function (html) {
    var m = html.match(/src\s*:\s*['"](https?:\/\/[^'"]+\.mp4[^'"]*)['"]/i) ||
            html.match(/(https?:\/\/[a-z0-9.-]*mp4upload\.com(?::\d+)?\/d\/[^"'<>\\\s]+\.mp4)/i);
    if (!m) return null;
    return {
      name: 'AnimeNoLimit • Mp4Upload',
      title: 'Mp4Upload • ' + qualityLabel + ' • RO Sub',
      description: 'Mp4Upload • ' + qualityLabel + ' • RO Sub',
      url: decodeHtmlEntities(m[1]),
      quality: qualityLabel,
      headers: {
        'Referer': 'https://www.mp4upload.com/',
        'User-Agent': UA
      }
    };
  }).catch(function () { return null; });
}

function extractSendvid(embedUrl, qualityLabel) {
  return httpGet(embedUrl, { 'Referer': BASE_URL + '/' }).then(function (html) {
    var m = html.match(/<source[^>]+src=["']([^"']+\.mp4[^"']*)["']/i) ||
            html.match(/(https?:\/\/videos\d*\.sendvid\.com\/[^"'<>\\\s]+\.mp4[^"'<>\\\s]*)/i) ||
            html.match(/<meta[^>]+property=["']og:video(?::url)?["'][^>]+content=["']([^"']+\.mp4[^"']*)["']/i);
    if (!m) return null;
    return {
      name: 'AnimeNoLimit • Sendvid',
      title: 'Sendvid • ' + qualityLabel + ' • RO Sub',
      description: 'Sendvid • ' + qualityLabel + ' • RO Sub',
      url: decodeHtmlEntities(m[1]),
      quality: qualityLabel,
      headers: {
        'Referer': 'https://sendvid.com/',
        'User-Agent': UA
      }
    };
  }).catch(function () { return null; });
}

function getStreams(tmdbId, mediaType, seasonNum, episodeNum) {
  try {
    var id = String(tmdbId || '').trim();
    if (!/^\d+$/.test(id)) return Promise.resolve([]);
    var type = mediaType === 'movie' ? 'movie' : 'tv';
    var sNum = parseInt(seasonNum, 10) || 1;
    var eNum = parseInt(episodeNum, 10) || 1;
    var staticAbs = type === 'tv' ? getStaticAbsEp(id, sNum, eNum) : null;
    var needOffset = type === 'tv' && sNum > 1 && eNum < 50 && staticAbs === null;
    anlLog('start ' + id + ' ' + type + ' S' + sNum + 'E' + eNum);
    return getArmData(id, type).then(function (arm) {
      var azP = (needOffset || !arm) ? getAniZipData(id, type) : Promise.resolve(null);
      return azP.then(function (azData) {
        var alId = (arm && arm.alId) || (azData && azData.alId) || null;
        var malId = (arm && arm.malId) || (azData && azData.malId) || null;
        var imdbId = (arm && arm.imdbId) || (azData && azData.imdbId) || null;
        if (!azData && !alId && !malId) { anlLog('no meta'); return null; }
        var alP = getAniListChain(alId, needOffset ? Math.min(sNum + 2, 8) : 1);
        var epInfo = staticAbs !== null ? { absEp: staticAbs, relEp: eNum } : (azData ? lookupAniZipEpisode(azData, sNum, eNum) : { absEp: null, relEp: null });
        var cmP = (needOffset && imdbId && !epInfo.absEp) ? getCinemetaSummary(imdbId) : Promise.resolve(null);
        return Promise.all([alP, cmP]).then(function (pair) {
          var alChain = pair[0] || [], cmData = pair[1] || null;
          var base = alChain.length > 0 ? alChain[0] : null;
          var meta = azData || {
            titles: { en: (base && base.english) || '', 'x-jat': (base && base.romaji) || '' },
            malId: malId, alId: alId, imdbId: imdbId, episodes: {}, episodeCount: (base && base.episodes) || 0
          };
          var target = resolveEpisodeTarget(meta, epInfo, cmData, alChain, type, sNum, eNum);
          var matchKey = id + '|' + type + '|' + sNum + '|' + (target.targetMalId || '');
          var cached = cacheGet(_matchCache, matchKey);
          if (cached) {
            var cu = resolveUrlFromMatch(cached, type, sNum, eNum, target);
            if (cu) return cu;
          }
          var queries = buildSearchQueries(meta.titles || {}, target, sNum);
          if (!queries.length) { anlLog('no queries'); return null; }
          var epToTry = type === 'tv' ? (sNum <= 1 ? eNum : target.targetAbs) : null;
          var isLong = Boolean(type === 'tv' && base && (base.episodes === null || base.episodes >= 200));
          function viaAnime() {
            return findMatchingAnime(queries, id, target, type, sNum, eNum).then(function (m) {
              if (!m) return null;
              cacheSet(_matchCache, matchKey, m, 8);
              return resolveUrlFromMatch(m, type, sNum, eNum, target);
            });
          }
          if (isLong && epToTry > 0) {
            return findWatchUrlViaEpisodeSearch(queries, epToTry).then(function (u) { return u || viaAnime(); });
          }
          return viaAnime().then(function (u) {
            return u || (epToTry > 0 ? findWatchUrlViaEpisodeSearch(queries, epToTry) : null);
          });
        });
      });
    }).then(function (watchUrl) {
      if (!watchUrl) { anlLog('no watchUrl'); return []; }
      anlLog('watch ' + watchUrl);
      return httpGet(watchUrl, { 'Referer': BASE_URL + '/' });
    }).then(function (epHtml) {
      if (!epHtml || typeof epHtml !== 'string') return [];
      var embeds = collectEmbedUrls(epHtml), q = detectPageQuality(epHtml);
      anlLog('embeds ' + embeds.length);
      var tasks = [];
      for (var i = 0; i < embeds.length; i++) {
        var u = embeds[i];
        if (/vidmoly\./i.test(u)) tasks.push(extractVidMoly(u, q));
        else if (/mp4upload\.com/i.test(u)) tasks.push(extractMp4Upload(u, q));
        else if (/sendvid\.com/i.test(u)) tasks.push(extractSendvid(u, q));
      }
      if (!tasks.length) return [];
      return Promise.all(tasks).then(function (res) {
        var out = [], seen = {};
        for (var j = 0; j < res.length; j++) {
          if (res[j] && res[j].url && !seen[res[j].url]) { seen[res[j].url] = true; out.push(res[j]); }
        }
        anlLog('streams ' + out.length);
        return out;
      });
    }).catch(function (err) {
      anlLog('err ' + (err && err.message ? err.message : String(err)));
      return [];
    });
  } catch (e) {
    anlLog('sync ' + (e && e.message ? e.message : String(e)));
    return Promise.resolve([]);
  }
}

if (typeof globalThis !== 'undefined') {
  globalThis.getStreams = getStreams;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getStreams: getStreams };
}
