import urllib.request
import xml.etree.ElementTree as ET
import time
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

# Simple in-memory cache
cache = {
    "data": None,
    "last_updated": 0
}
CACHE_DURATION = 600  # 10 minutes cache

def fetch_and_parse_feed():
    url = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
    req = urllib.request.Request(
        url,
        headers={
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
        }
    )
    
    with urllib.request.urlopen(req, timeout=15) as response:
        xml_data = response.read()
    
    root = ET.fromstring(xml_data)
    
    # Atom namespace
    ns = {'atom': 'http://www.w3.org/2005/Atom'}
    
    entries = []
    for entry in root.findall('atom:entry', ns):
        title_el = entry.find('atom:title', ns)
        title_text = title_el.text if title_el is not None else "Unknown Date"
        
        updated_el = entry.find('atom:updated', ns)
        updated_text = updated_el.text if updated_el is not None else ""
        
        # Look for alternate link
        link_el = entry.find("atom:link[@rel='alternate']", ns)
        if link_el is None:
            link_el = entry.find("atom:link", ns)
        
        link_href = ""
        if link_el is not None:
            link_href = link_el.attrib.get('href', '')
            
        content_el = entry.find('atom:content', ns)
        content_html = content_el.text if content_el is not None else ""
        
        entries.append({
            'date': title_text,
            'updated': updated_text,
            'link': link_href,
            'content': content_html
        })
        
    return entries

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/releases')
def get_releases():
    force_refresh = request.args.get('refresh', 'false').lower() == 'true'
    now = time.time()
    
    # Check if cache is valid and refresh is not forced
    if not force_refresh and cache["data"] is not None and (now - cache["last_updated"] < CACHE_DURATION):
        return jsonify({
            "source": "cache",
            "last_updated": cache["last_updated"],
            "releases": cache["data"]
        })
        
    try:
        releases = fetch_and_parse_feed()
        cache["data"] = releases
        cache["last_updated"] = now
        return jsonify({
            "source": "live",
            "last_updated": now,
            "releases": releases
        })
    except Exception as e:
        # If live fetch fails, return cache if available, else error
        if cache["data"] is not None:
            return jsonify({
                "source": "cache_fallback",
                "error": str(e),
                "last_updated": cache["last_updated"],
                "releases": cache["data"]
            })
        return jsonify({
            "error": "Failed to fetch release notes: " + str(e)
        }), 500

if __name__ == '__main__':
    app.run(debug=True, host='127.0.0.1', port=5000)
