package com.hexalion.ai;

import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

final class HexaSearch {
    private static final String TAG = "HexaSearch";
    private static final String UA = "HexaLionAI/1.3 (Android; local assistant)";

    static String search(String query) {
        JSONObject out = new JSONObject();
        JSONArray sources = new JSONArray();
        try {
            String q = query == null ? "" : query.trim();
            if (q.isEmpty()) {
                out.put("ok", false);
                out.put("error", "empty");
                return out.toString();
            }

            wikiSearch("fr", q, sources);
            if (sources.length() < 2) {
                wikiSearch("en", q, sources);
            }
            duckInstant(q, sources);

            StringBuilder summary = new StringBuilder();
            for (int i = 0; i < sources.length() && i < 4; i++) {
                JSONObject s = sources.getJSONObject(i);
                if (summary.length() > 0) summary.append("\n");
                summary.append("• ").append(s.optString("title")).append(" — ")
                        .append(s.optString("snippet"));
            }

            out.put("ok", sources.length() > 0);
            out.put("query", q);
            out.put("summary", summary.toString());
            out.put("sources", sources);
            if (sources.length() == 0) out.put("error", "no_results");
            return out.toString();
        } catch (Exception e) {
            Log.w(TAG, "search failed", e);
            try {
                out.put("ok", false);
                out.put("error", e.getMessage() == null ? "offline" : e.getMessage());
                out.put("sources", sources);
            } catch (Exception ignored) {}
            return out.toString();
        }
    }

    static String httpGet(String url) throws Exception {
        if (!allowed(url)) {
            throw new IllegalArgumentException("URL non autorisée");
        }
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(8000);
        conn.setInstanceFollowRedirects(true);
        conn.setRequestProperty("User-Agent", UA);
        conn.setRequestProperty("Accept", "application/json,text/html;q=0.8,*/*;q=0.5");
        int code = conn.getResponseCode();
        InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
        if (in == null) throw new IllegalStateException("HTTP " + code);
        String body = readLimited(in, 350_000);
        conn.disconnect();
        if (code >= 400) throw new IllegalStateException("HTTP " + code);
        return body;
    }

    private static boolean allowed(String url) {
        if (url == null) return false;
        String u = url.toLowerCase(Locale.US);
        if (!u.startsWith("https://")) return false;
        return u.contains(".wikipedia.org/")
                || u.startsWith("https://api.duckduckgo.com/")
                || u.startsWith("https://duckduckgo.com/");
    }

    private static void wikiSearch(String lang, String query, JSONArray sources) {
        try {
            String api = "https://" + lang + ".wikipedia.org/w/api.php?action=query&list=search&srlimit=3&format=json&utf8=1&srsearch="
                    + URLEncoder.encode(query, "UTF-8");
            JSONObject json = new JSONObject(httpGet(api));
            JSONArray hits = json.optJSONObject("query") != null
                    ? json.getJSONObject("query").optJSONArray("search")
                    : null;
            if (hits == null) return;
            for (int i = 0; i < hits.length() && sources.length() < 5; i++) {
                JSONObject hit = hits.getJSONObject(i);
                String title = hit.optString("title");
                String snippet = strip(hit.optString("snippet"));
                String pageUrl = "https://" + lang + ".wikipedia.org/wiki/"
                        + URLEncoder.encode(title.replace(' ', '_'), "UTF-8").replace("+", "%20");
                String extract = wikiSummary(lang, title);
                JSONObject src = new JSONObject();
                src.put("title", title + (lang.equals("fr") ? "" : " (EN)"));
                src.put("url", pageUrl);
                src.put("snippet", extract.isEmpty() ? snippet : extract);
                src.put("source", "Wikipedia");
                sources.put(src);
            }
        } catch (Exception e) {
            Log.w(TAG, "wiki " + lang + " failed", e);
        }
    }

    private static String wikiSummary(String lang, String title) {
        try {
            String url = "https://" + lang + ".wikipedia.org/api/rest_v1/page/summary/"
                    + URLEncoder.encode(title.replace(' ', '_'), "UTF-8").replace("+", "%20");
            JSONObject json = new JSONObject(httpGet(url));
            String extract = json.optString("extract", "");
            if (extract.length() > 420) extract = extract.substring(0, 417) + "…";
            return extract;
        } catch (Exception e) {
            return "";
        }
    }

    private static void duckInstant(String query, JSONArray sources) {
        try {
            String url = "https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&q="
                    + URLEncoder.encode(query, "UTF-8");
            JSONObject json = new JSONObject(httpGet(url));
            String abs = json.optString("AbstractText", "");
            String heading = json.optString("Heading", "");
            String absUrl = json.optString("AbstractURL", "");
            if (!abs.isEmpty()) {
                JSONObject src = new JSONObject();
                src.put("title", heading.isEmpty() ? "DuckDuckGo" : heading);
                src.put("url", absUrl.isEmpty() ? "https://duckduckgo.com/?q=" + URLEncoder.encode(query, "UTF-8") : absUrl);
                src.put("snippet", abs.length() > 420 ? abs.substring(0, 417) + "…" : abs);
                src.put("source", "DuckDuckGo");
                sources.put(src);
            }
            JSONArray related = json.optJSONArray("RelatedTopics");
            if (related != null) {
                for (int i = 0; i < related.length() && sources.length() < 6; i++) {
                    JSONObject rel = related.optJSONObject(i);
                    if (rel == null) continue;
                    String text = rel.optString("Text", "");
                    String first = rel.optString("FirstURL", "");
                    if (text.isEmpty() || first.isEmpty()) continue;
                    JSONObject src = new JSONObject();
                    src.put("title", text.length() > 72 ? text.substring(0, 69) + "…" : text);
                    src.put("url", first);
                    src.put("snippet", text);
                    src.put("source", "DuckDuckGo");
                    sources.put(src);
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "ddg failed", e);
        }
    }

    private static String strip(String html) {
        return html == null ? "" : html.replaceAll("<[^>]+>", "").replace("&quot;", "\"").replace("&#039;", "'").replace("&amp;", "&");
    }

    private static String readLimited(InputStream in, int max) throws Exception {
        BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        char[] buf = new char[4096];
        int n;
        while ((n = reader.read(buf)) != -1) {
            sb.append(buf, 0, n);
            if (sb.length() >= max) break;
        }
        reader.close();
        return sb.toString();
    }
}
