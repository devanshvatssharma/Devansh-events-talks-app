// App state
let allUpdates = []; // Flat array of all parsed update items
let selectedUpdate = null;
let currentPreset = 'informative';
let searchTimeout = null;

// Dynamic DOM elements getters to avoid race conditions during loading
const elements = {
    get btnRefresh() { return document.getElementById('btn-refresh'); },
    get lastUpdatedText() { return document.getElementById('last-updated-text'); },
    get searchInput() { return document.getElementById('search-input'); },
    get btnClearSearch() { return document.getElementById('btn-clear-search'); },
    get filterTabs() { return document.querySelectorAll('.filter-tab'); },
    get releasesFeed() { return document.getElementById('releases-feed'); },
    get feedLoader() { return document.getElementById('feed-loader'); },
    get feedError() { return document.getElementById('feed-error'); },
    get feedEmpty() { return document.getElementById('feed-empty'); },
    get errorMessage() { return document.getElementById('error-message'); },
    get btnRetry() { return document.getElementById('btn-retry'); },
    
    // Composer elements
    get composerPlaceholder() { return document.getElementById('composer-placeholder'); },
    get composerForm() { return document.getElementById('composer-form'); },
    get composerUpdateType() { return document.getElementById('composer-update-type'); },
    get composerUpdateDate() { return document.getElementById('composer-update-date'); },
    get tweetText() { return document.getElementById('tweet-text'); },
    get charCounter() { return document.getElementById('char-counter'); },
    get btnResetDraft() { return document.getElementById('btn-reset-draft'); },
    get presetButtons() { return document.querySelectorAll('.btn-preset'); },
    get btnDeselect() { return document.getElementById('btn-deselect'); },
    get btnShareTweet() { return document.getElementById('btn-share-tweet'); },
    get composerSection() { return document.getElementById('composer-section'); }
};

// Initialize the application safely
function init() {
    // Load initial feed data
    fetchReleases(false);

    // Event listeners
    elements.btnRefresh.addEventListener('click', () => fetchReleases(true));
    elements.btnRetry.addEventListener('click', () => fetchReleases(true));
    
    // Search input handlers
    elements.searchInput.addEventListener('input', handleSearchInput);
    elements.btnClearSearch.addEventListener('click', clearSearch);
    
    // Filter tabs
    elements.filterTabs.forEach(tab => {
        tab.addEventListener('click', handleFilterChange);
    });

    // Preset options in Tweet Composer
    elements.presetButtons.forEach(btn => {
        btn.addEventListener('click', handlePresetChange);
    });

    // Custom draft edits
    elements.tweetText.addEventListener('input', handleTweetTextInput);
    
    // Resets and Deselect
    elements.btnResetDraft.addEventListener('click', resetTweetDraft);
    elements.btnDeselect.addEventListener('click', deselectCard);
    
    // Tweet Share Action
    elements.btnShareTweet.addEventListener('click', shareTweet);
}

// Check document readystate to avoid missing DOMContentLoaded
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

// Fetch releases from the backend Flask API
async function fetchReleases(forceRefresh = false) {
    setLoadingState(true);
    
    const url = `/api/releases${forceRefresh ? '?refresh=true' : ''}`;
    
    try {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Server returned status ${response.status}`);
        }
        
        const data = await response.json();
        
        if (data.error) {
            throw new Error(data.error);
        }
        
        // Parse raw XML updates into clean sub-update objects
        allUpdates = parseFeedEntries(data.releases);
        
        // Update "last updated" indicator
        updateLastUpdatedTime(data.last_updated);
        
        // Refresh feed display
        renderFeed();
        
        // Auto-deselect if the selected item is no longer available (rare)
        if (selectedUpdate) {
            const stillExists = allUpdates.find(up => up.id === selectedUpdate.id);
            if (!stillExists) {
                deselectCard();
            }
        }
        
        setLoadingState(false);
    } catch (error) {
        console.error('Error fetching release notes:', error);
        elements.errorMessage.textContent = error.message || 'An error occurred while loading release notes.';
        setLoadingState(false);
        showErrorScreen(true);
    }
}

// Set state elements during API request loading
function setLoadingState(isLoading) {
    if (isLoading) {
        elements.btnRefresh.classList.add('loading');
        elements.btnRefresh.disabled = true;
        elements.releasesFeed.style.display = 'none';
        showErrorScreen(false);
        elements.feedEmpty.style.display = 'none';
        elements.feedLoader.style.display = 'flex';
    } else {
        elements.btnRefresh.classList.remove('loading');
        elements.btnRefresh.disabled = false;
        elements.feedLoader.style.display = 'none';
        elements.releasesFeed.style.display = 'flex';
    }
}

function showErrorScreen(show) {
    elements.feedError.style.display = show ? 'flex' : 'none';
    if (show) {
        elements.releasesFeed.style.display = 'none';
    }
}

// Format last updated timestamp
function updateLastUpdatedTime(unixTimestamp) {
    const date = new Date(unixTimestamp * 1000);
    const timeString = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    elements.lastUpdatedText.textContent = `Last updated: ${timeString}`;
}

// Convert RSS feed items into individual updates
function parseFeedEntries(releases) {
    const list = [];
    const parser = new DOMParser();
    
    releases.forEach((entry) => {
        const doc = parser.parseFromString(entry.content, 'text/html');
        const children = Array.from(doc.body.children);
        
        // Handle cases where feed content does not use H3 markers (treat as one update)
        const h3Elements = doc.querySelectorAll('h3');
        if (h3Elements.length === 0) {
            const cleanedContent = entry.content.trim();
            if (cleanedContent) {
                list.push({
                    id: `${entry.date}-0`,
                    date: entry.date,
                    link: entry.link,
                    type: 'Other',
                    html: cleanedContent,
                    text: doc.body.textContent.trim()
                });
            }
            return;
        }
        
        let currentUpdate = null;
        let index = 0;
        
        children.forEach(child => {
            if (child.tagName === 'H3') {
                if (currentUpdate) {
                    list.push(currentUpdate);
                }
                currentUpdate = {
                    id: `${entry.date}-${index++}`,
                    date: entry.date,
                    link: entry.link,
                    type: child.textContent.trim(),
                    html: '',
                    text: ''
                };
            } else {
                if (!currentUpdate) {
                    currentUpdate = {
                        id: `${entry.date}-${index++}`,
                        date: entry.date,
                        link: entry.link,
                        type: 'Other',
                        html: '',
                        text: ''
                    };
                }
                currentUpdate.html += child.outerHTML;
                currentUpdate.text += child.textContent + ' ';
            }
        });
        
        if (currentUpdate) {
            list.push(currentUpdate);
        }
    });
    
    // Clean spaces in text equivalents
    list.forEach(up => {
        up.text = up.text.replace(/\s+/g, ' ').trim();
    });
    
    return list;
}

// Get the active filter and search text to return subset of updates
function getFilteredUpdates() {
    const activeTab = document.querySelector('.filter-tab.active');
    const filter = activeTab ? activeTab.getAttribute('data-filter') : 'all';
    const query = elements.searchInput.value.toLowerCase().trim();
    
    return allUpdates.filter(update => {
        // Apply category filter
        if (filter !== 'all') {
            const updateTypeLower = update.type.toLowerCase();
            if (filter === 'feature' && updateTypeLower !== 'feature') return false;
            if (filter === 'issue' && updateTypeLower !== 'issue') return false;
            if (filter === 'deprecation' && updateTypeLower !== 'deprecation') return false;
            if (filter === 'other') {
                if (updateTypeLower === 'feature' || updateTypeLower === 'issue' || updateTypeLower === 'deprecation') {
                    return false;
                }
            }
        }
        
        // Apply search query
        if (query) {
            const matchText = (update.type + ' ' + update.date + ' ' + update.text).toLowerCase();
            if (!matchText.includes(query)) return false;
        }
        
        return true;
    });
}

// Render the updates grouped by date
function renderFeed() {
    const filtered = getFilteredUpdates();
    elements.releasesFeed.innerHTML = '';
    
    if (filtered.length === 0) {
        elements.releasesFeed.style.display = 'none';
        elements.feedEmpty.style.display = 'flex';
        return;
    }
    
    elements.releasesFeed.style.display = 'flex';
    elements.feedEmpty.style.display = 'none';
    
    // Group updates by date string
    const groups = {};
    filtered.forEach(update => {
        if (!groups[update.date]) {
            groups[update.date] = [];
        }
        groups[update.date].push(update);
    });
    
    // Render groups
    Object.keys(groups).forEach(dateStr => {
        const groupEl = document.createElement('div');
        groupEl.className = 'date-group';
        
        const firstUpdate = groups[dateStr][0];
        const dateHeader = document.createElement('div');
        dateHeader.className = 'date-header';
        
        const dateTitle = document.createElement('span');
        dateTitle.textContent = dateStr;
        dateHeader.appendChild(dateTitle);
        
        if (firstUpdate.link) {
            const dateLink = document.createElement('a');
            dateLink.className = 'date-link';
            dateLink.href = firstUpdate.link;
            dateLink.target = '_blank';
            dateLink.innerHTML = `
                <span>Open Release Notes</span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                    <polyline points="15 3 21 3 21 9"></polyline>
                    <line x1="10" y1="14" x2="21" y2="3"></line>
                </svg>
            `;
            dateHeader.appendChild(dateLink);
        }
        
        groupEl.appendChild(dateHeader);
        
        groups[dateStr].forEach(update => {
            const card = document.createElement('div');
            const isSelected = selectedUpdate && selectedUpdate.id === update.id;
            card.className = `update-card ${isSelected ? 'selected' : ''}`;
            card.setAttribute('data-id', update.id);
            
            // Generate Badge Class
            const typeLower = update.type.toLowerCase();
            let badgeClass = 'badge-other';
            if (typeLower === 'feature') badgeClass = 'badge-feature';
            else if (typeLower === 'issue') badgeClass = 'badge-issue';
            else if (typeLower === 'deprecation') badgeClass = 'badge-deprecation';
            else if (typeLower === 'change') badgeClass = 'badge-change';
            
            card.innerHTML = `
                <div class="card-checkbox-container">
                    <svg class="check-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                </div>
                <div class="card-header">
                    <span class="badge ${badgeClass}">${getCategoryEmoji(update.type)} ${update.type}</span>
                </div>
                <div class="card-body">
                    ${update.html}
                </div>
            `;
            
            // Add click listener
            card.addEventListener('click', (e) => {
                // Prevent trigger if they click an anchor tag inside card body
                if (e.target.tagName === 'A') {
                    e.stopPropagation();
                    return;
                }
                handleCardSelect(update);
            });
            
            groupEl.appendChild(card);
        });
        
        elements.releasesFeed.appendChild(groupEl);
    });
}

function getCategoryEmoji(type) {
    const t = type.toLowerCase();
    if (t === 'feature') return '🚀';
    if (t === 'issue') return '⚠️';
    if (t === 'deprecation') return '🛑';
    if (t === 'change') return '🔄';
    return '📝';
}

// Handling selection logic
function handleCardSelect(update) {
    if (selectedUpdate && selectedUpdate.id === update.id) {
        // Deselect if clicked same card
        deselectCard();
    } else {
        // Select new card
        selectedUpdate = update;
        
        // Visual indicator update
        document.querySelectorAll('.update-card').forEach(card => {
            if (card.getAttribute('data-id') === update.id) {
                card.classList.add('selected');
            } else {
                card.classList.remove('selected');
            }
        });
        
        // Show composer panel
        elements.composerPlaceholder.style.display = 'none';
        elements.composerForm.style.display = 'flex';
        
        // Set metadata badges
        elements.composerUpdateDate.textContent = update.date;
        elements.composerUpdateType.textContent = update.type;
        
        // Update badge theme
        elements.composerUpdateType.className = 'badge';
        const typeLower = update.type.toLowerCase();
        if (typeLower === 'feature') elements.composerUpdateType.classList.add('badge-feature');
        else if (typeLower === 'issue') elements.composerUpdateType.classList.add('badge-issue');
        else if (typeLower === 'deprecation') elements.composerUpdateType.classList.add('badge-deprecation');
        else if (typeLower === 'change') elements.composerUpdateType.classList.add('badge-change');
        else elements.composerUpdateType.classList.add('badge-other');
        
        // Generate tweet text
        generateTweetDraft();
        
        // Update mobile view status
        document.body.classList.add('composer-open');
        
        // Scroll composer into view on mobile
        if (window.innerWidth <= 768) {
            elements.composerSection.scrollIntoView({ behavior: 'smooth' });
        }
    }
}

function deselectCard() {
    selectedUpdate = null;
    document.querySelectorAll('.update-card').forEach(c => c.classList.remove('selected'));
    elements.composerPlaceholder.style.display = 'flex';
    elements.composerForm.style.display = 'none';
    document.body.classList.remove('composer-open');
}

// Generate templates for X posts
function generateTweetDraft() {
    if (!selectedUpdate) return;
    
    // Clean up summary (limit to a clean length for tweets)
    let bodyText = selectedUpdate.text;
    
    // Replace double spaces
    bodyText = bodyText.replace(/\s+/g, ' ').trim();
    
    const maxTextLength = 160;
    let textSnippet = bodyText;
    if (bodyText.length > maxTextLength) {
        textSnippet = bodyText.substring(0, maxTextLength).trim() + '...';
    }
    
    let draftText = '';
    const bqTag = '#BigQuery #GoogleCloud';
    const linkStr = selectedUpdate.link ? `\nDetails: ${selectedUpdate.link}` : '';
    
    if (currentPreset === 'informative') {
        draftText = `📢 BigQuery Update (${selectedUpdate.date}): [${selectedUpdate.type}] ${textSnippet}${linkStr}`;
    } else if (currentPreset === 'hype') {
        draftText = `🚀 New #BigQuery update released!\n\n${getCategoryEmoji(selectedUpdate.type)} [${selectedUpdate.type}]: ${textSnippet}\n${linkStr}\n${bqTag}`;
    } else if (currentPreset === 'quick') {
        draftText = `BQ [${selectedUpdate.type}] (${selectedUpdate.date}): ${textSnippet}${linkStr ? '\n' + selectedUpdate.link : ''}`;
    }
    
    elements.tweetText.value = draftText;
    updateCharCounter();
}

// Update Tweet Composer Character Counter
function updateCharCounter() {
    const len = elements.tweetText.value.length;
    elements.charCounter.textContent = `${len} / 280`;
    
    elements.charCounter.className = 'char-counter';
    if (len > 280) {
        elements.charCounter.classList.add('danger');
    } else if (len >= 260) {
        elements.charCounter.classList.add('warning');
    }
}

// Inputs and presets handling
function handleTweetTextInput() {
    updateCharCounter();
}

function handlePresetChange(e) {
    elements.presetButtons.forEach(b => b.classList.remove('active'));
    e.target.classList.add('active');
    currentPreset = e.target.getAttribute('data-preset');
    generateTweetDraft();
}

function resetTweetDraft() {
    generateTweetDraft();
}

function handleSearchInput() {
    if (elements.searchInput.value) {
        elements.btnClearSearch.style.display = 'block';
    } else {
        elements.btnClearSearch.style.display = 'none';
    }
    
    // Debounce search
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
        renderFeed();
    }, 250);
}

// Clear Search Query
function clearSearch() {
    elements.searchInput.value = '';
    elements.btnClearSearch.style.display = 'none';
    renderFeed();
}

function handleFilterChange(e) {
    elements.filterTabs.forEach(t => t.classList.remove('active'));
    e.target.classList.add('active');
    renderFeed();
}

// Share text on X (Twitter)
function shareTweet() {
    const text = elements.tweetText.value;
    const shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
    window.open(shareUrl, '_blank');
}
