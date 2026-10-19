import "bootstrap";
import "./style.scss";
import { marked } from "marked";
import MiniSearch from "minisearch";
import { makeActiveInNav } from "../../utils/utils.js";

// Documentation configuration
const DOCS_CONFIG = {
  chapters: [
    {
      slug: "01_Introduction",
      title: "Introduction",
      order: 1,
    },
    {
      slug: "02_Organisation_Structure",
      title: "Organisation Structure",
      order: 2,
    },
    {
      slug: "03_Organisation_Overview",
      title: "Organisation Overview",
      order: 3,
    },
    {
      slug: "04_Global_Settings",
      title: "Global Settings",
      order: 4,
    },
    {
      slug: "05_Templates",
      title: "Templates",
      order: 5,
    },
    {
      slug: "06_Branch_Subpages",
      title: "Branch Subpages",
      order: 6,
    },
    {
      slug: "07_Edit_Content",
      title: "Edit Content",
      order: 7,
    },
    {
      slug: "08_User_Menu",
      title: "User Menu",
      order: 8,
    },
    {
      slug: "09_Changelog",
      title: "Changelog",
      order: 9,
    },
  ],
};

class DocumentationApp {
  constructor() {
    this.chapters = DOCS_CONFIG.chapters;
    this.currentChapterIndex = -1;
    this.loadedChapters = {}; // Cache for chapter content
    this.searchIndex = null;
    this.searchData = [];
    this.scrollListener = null; // Track scroll listener for cleanup

    // Scroll offset for section navigation - ensures headings are clearly visible
    this.SECTION_SCROLL_OFFSET = 20;

    // DOM elements
    this.docContainer = document.querySelector(".documentation-container");
    this.tocContent = document.querySelector(".toc-content");
    this.nextChapterBtn = document.getElementById("next-chapter-btn");
    this.nextChapterTitle = document.getElementById("next-chapter-title");
    this.searchInput = document.getElementById("doc-search");
    this.searchResults = document.getElementById("search-results");
    this.loadingOverlay = document.getElementById("loading-overlay");

    this.init();
  }

  async init() {
    // Initialize documentation functionality
    this.renderTableOfContents();
    await this.buildSearchIndex();
    // Re-render after index is built so localizedTitles extracted from fetched
    // chapter content are reflected in the table of contents.
    this.renderTableOfContents();
    this.setupSearch();
    this.setupNavigation();

    // Load the first chapter by default or handle hash navigation
    const urlHash = window.location.hash.substring(1);
    if (urlHash) {
      this.handleHashNavigation(urlHash);
    } else {
      await this.loadChapter(this.chapters[0].slug);
    }

    // Hide loading overlay
    this.hideLoadingOverlay();
  }

  renderTableOfContents() {
    if (!this.tocContent) return;

    const tocHTML = this.chapters
      .sort((a, b) => a.order - b.order) // Sort chapters by order number
      .map((chapter) => {
        const displayTitle = chapter.localizedTitle || chapter.title;
        return `
      <div class="toc-chapter">
        <a href="#${chapter.slug}" class="chapter-link" data-chapter="${chapter.slug}">
          ${chapter.order}. ${displayTitle}
        </a>
        <div class="chapter-sections" id="sections-${chapter.slug}">
          <!-- Sections will be populated when chapter is loaded -->
        </div>
      </div>
    `;
      })
      .join("");

    this.tocContent.innerHTML = tocHTML;

    // Add click handlers for chapter links
    this.tocContent.querySelectorAll(".chapter-link").forEach((link) => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        const chapterSlug = link.getAttribute("data-chapter");
        this.loadChapter(chapterSlug);
        window.location.hash = chapterSlug;
      });
    });
  }

  /**
   * @description Creates an instance of the Renderer class from Marked and adds section numbering to headings, based on the chapters order number
   * @param {DocumentationApp.chapters[]} chapters
   * @param {string} slug
   * @returns New Renderer class to use when parsing the markdown content with Marked
   */
  async renderSectionNumbering(chapters, slug) {
    const renderer = new marked.Renderer();

    // Track the levels for a specific file
    let h2Count = 0;
    let h3Count = 0;
    let h4Count = 0;

    renderer.heading = function ({ tokens, depth }) {
      const text = this.parser.parseInline(tokens);
      const chapterOrder = chapters.find((c) => c.slug === slug).order;

      if (depth === 1) {
        return `<h1>${chapterOrder}. ${text}</h1>`;
      }
      if (depth === 2) {
        h2Count++;
        h3Count = 0; // reset h3 when a new h2 starts
        if (chapterOrder === 9) {
          return `<h2>${text}</h2>`; // No numbering for changelog chapter
        }
        return `<h2>${chapterOrder}.${h2Count}. ${text}</h2>`;
      }
      if (depth === 3) {
        h3Count++;
        h4Count = 0;
        return `<h3>${chapterOrder}.${h2Count}.${h3Count}. ${text}</h3>`;
      }
      if (depth === 4) {
        h4Count++;
        return `<h4>${chapterOrder}.${h2Count}.${h3Count}.${h4Count}. ${text}</h4>`;
      }
      return `<h${depth}>${text}</h${depth}>`;
    };

    return renderer;
  }

  /**
   * Returns the ordered list of URLs to try for a chapter, with the
   * current UI language first and English as a fallback.
   */
  buildFetchUrls(slug) {
    const lang = document.documentElement.lang || "en";
    const urls = [`/docs/${lang}/${slug}.md`];
    if (lang !== "en") {
      urls.push(`/docs/en/${slug}.md`); // Fallback to English
    }
    return urls;
  }

  /**
   * Fetches a single markdown URL and renders it to HTML using the
   * section-numbered renderer. Returns null when the request fails or
   * the response is not OK.
   */
  async fetchMarkdownAsHtml(url, slug) {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const markdownContent = await response.text();
      const renderer = await this.renderSectionNumbering(this.chapters, slug);
      return marked.parse(markdownContent, { renderer });
    } catch (error) {
      console.warn(`Failed to fetch ${url}:`, error);
      return null;
    }
  }

  /**
   * Parses the rendered HTML and stores a clean localized title on the
   * matching chapter object. Silently ignores DOM-parsing errors.
   */
  extractLocalizedTitle(htmlContent, slug) {
    try {
      const doc = new DOMParser().parseFromString(htmlContent, "text/html");
      const h1 = doc.querySelector("h1");
      if (!h1 || !h1.textContent.trim()) return;
      const chapter = this.chapters.find((c) => c.slug === slug);
      if (!chapter) return;
      const prefix = `${chapter.order}. `;
      const rawTitle = h1.textContent.trim();
      chapter.localizedTitle = rawTitle.startsWith(prefix)
        ? rawTitle.slice(prefix.length)
        : rawTitle;
    } catch (e) {
      // ignore parsing errors and keep original title
      console.warn("Could not parse localized title for", slug, e);
    }
  }

  async fetchChapterContent(slug) {
    if (this.loadedChapters[slug]) {
      return this.loadedChapters[slug];
    }

    for (const url of this.buildFetchUrls(slug)) {
      const htmlContent = await this.fetchMarkdownAsHtml(url, slug);
      if (htmlContent !== null) {
        this.loadedChapters[slug] = htmlContent;
        this.extractLocalizedTitle(htmlContent, slug);
        return htmlContent;
      }
    }

    console.error("Error fetching chapter:", slug);
    return `<h1>Error Loading Chapter</h1><p>Could not load chapter: ${slug}</p>`;
  }

  async loadChapter(slug) {
    const chapterIndex = this.chapters.findIndex((ch) => ch.slug === slug);
    if (chapterIndex === -1) return;

    this.currentChapterIndex = chapterIndex;

    // Show loading state
    this.docContainer.innerHTML =
      '<div class="text-center p-5"><div class="spinner-border text-primary" role="status"><span class="visually-hidden">Loading...</span></div></div>';

    // Fetch and render content
    const content = await this.fetchChapterContent(slug);
    this.docContainer.innerHTML = content;

    // Update table of contents
    this.updateTocActive(slug);
    this.updateChapterSections(slug);

    // Update next chapter button
    this.updateNextChapterButton();

    // Scroll to top
    this.docContainer.scrollTop = 0;
  }

  updateTocActive(activeSlug) {
    // Remove active class from all chapter links
    this.tocContent.querySelectorAll(".chapter-link").forEach((link) => {
      link.classList.remove("active");
    });

    // Add active class to current chapter
    const activeLink = this.tocContent.querySelector(
      `[data-chapter="${activeSlug}"]`,
    );
    if (activeLink) {
      activeLink.classList.add("active");
    }
  }

  updateChapterSections(slug) {
    const sectionsContainer = document.getElementById(`sections-${slug}`);
    if (!sectionsContainer) return;

    // Hide all chapter sections first
    this.tocContent
      .querySelectorAll(".chapter-sections")
      .forEach((sections) => {
        sections.classList.remove("show");
      });

    // Extract headings, assign IDs, and build accordion hierarchy
    const headings = this.docContainer.querySelectorAll("h2, h3, h4");
    const hierarchy = this.buildSectionHierarchy(headings);
    const sectionsHTML = hierarchy
      .map((node) => this.renderSectionNode(node))
      .join("");

    sectionsContainer.innerHTML = sectionsHTML;
    sectionsContainer.classList.add("show");

    // Add click handlers for section links
    sectionsContainer.querySelectorAll(".section-link").forEach((link) => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        const sectionId = link.getAttribute("data-section");
        const targetElement = document.getElementById(sectionId);
        if (targetElement) {
          // Update URL to include both chapter and section
          window.location.hash = `${slug}#${sectionId}`;

          // Scroll with some space above the heading
          const elementTop = targetElement.offsetTop;
          const scrollTop = elementTop - this.SECTION_SCROLL_OFFSET;
          this.docContainer.scrollTo({
            top: scrollTop,
            behavior: "smooth",
          });
        }
      });
    });

    // Add click handlers for accordion toggles
    sectionsContainer
      .querySelectorAll(".toc-accordion-toggle")
      .forEach((toggle) => {
        toggle.addEventListener("click", () => {
          const body = toggle.closest(
            ".toc-accordion-header",
          ).nextElementSibling;
          const isExpanded = toggle.getAttribute("aria-expanded") === "true";
          toggle.setAttribute("aria-expanded", String(!isExpanded));
          body.classList.toggle("show");
        });
      });

    // Set up scroll tracking for active sections
    this.setupSectionScrollTracking(slug);
  }

  /**
   * Builds a hierarchical structure of sections based on heading levels (h2, h3, h4) for the current chapter.
   */
  buildSectionHierarchy(headings) {
    let h2Node = null;
    let h3Node = null;
    const root = [];

    Array.from(headings).forEach((heading) => {
      const id = this.generateSectionId(heading.textContent);
      heading.id = id;
      const node = {
        id,
        text: heading.textContent,
        level: parseInt(heading.tagName[1]),
        children: [],
      };

      if (node.level === 2) {
        h2Node = node;
        h3Node = null;
        root.push(node);
      } else if (node.level === 3) {
        h3Node = node;
        (h2Node ? h2Node.children : root).push(node);
      } else if (node.level === 4) {
        const parent = h3Node || h2Node;
        (parent ? parent.children : root).push(node);
      }
    });

    return root;
  }

  /**
   * Renders a section node as HTML, including any child nodes.
   */
  renderSectionNode(node) {
    const levelClass = `toc-h${node.level}`;
    const linkHTML = `<a href="#${node.id}" class="section-link ${levelClass}" data-section="${node.id}">${node.text}</a>`;

    if (node.children.length === 0) {
      return linkHTML;
    }

    const childrenHTML = node.children
      .map((child) => this.renderSectionNode(child))
      .join("");

    return `
      <div class="toc-accordion">
        <div class="toc-accordion-header">
          ${linkHTML}
          <button class="toc-accordion-toggle" aria-expanded="false">
            <span class="material-symbols-outlined">expand_more</span>
          </button>
        </div>
        <div class="toc-accordion-body">
          ${childrenHTML}
        </div>
      </div>
    `;
  }

  generateSectionId(text) {
    return text
      .toLowerCase()
      .replace(/[^\w\s-]/g, "") // Remove special characters
      .replace(/[\s_-]+/g, "-") // Replace spaces and underscores with hyphens
      .replace(/^-+|-+$/g, ""); // Remove leading/trailing hyphens
  }

  updateNextChapterButton() {
    const nextChapterIndex = this.currentChapterIndex + 1;

    if (nextChapterIndex < this.chapters.length) {
      const nextChapter = this.chapters[nextChapterIndex];
      const nextTitle = nextChapter.localizedTitle || nextChapter.title;
      this.nextChapterTitle.textContent = nextTitle;
      this.nextChapterBtn.style.display = "inline-flex";

      // Remove existing click handlers and add new one
      this.nextChapterBtn.replaceWith(this.nextChapterBtn.cloneNode(true));
      this.nextChapterBtn = document.getElementById("next-chapter-btn");
      this.nextChapterTitle = document.getElementById("next-chapter-title");
      this.nextChapterTitle.textContent = nextTitle;

      this.nextChapterBtn.addEventListener("click", () => {
        this.loadChapter(nextChapter.slug);
        window.location.hash = nextChapter.slug;
      });
    } else {
      this.nextChapterBtn.style.display = "none";
    }
  }

  async buildSearchIndex() {
    this.searchIndex = new MiniSearch({
      idField: "id",
      fields: ["heading", "text", "chapterTitle"],
      storeFields: [
        "chapterSlug",
        "chapterTitle",
        "heading",
        "text",
        "sectionId",
      ],
    });

    let searchId = 0;

    for (const chapter of this.chapters) {
      const content = await this.fetchChapterContent(chapter.slug);
      const doc = new DOMParser().parseFromString(content, "text/html");

      // Index the chapter title (use localized title if available)
      const chapterTitleForIndex = chapter.localizedTitle || chapter.title;
      this.searchData.push({
        id: searchId++,
        chapterSlug: chapter.slug,
        chapterTitle: chapterTitleForIndex,
        heading: chapterTitleForIndex,
        text: "",
        sectionId: null,
      });

      // Index headings and their content
      const headings = doc.querySelectorAll("h1, h2, h3, h4, h5, h6");
      headings.forEach((heading) => {
        const headingText = heading.textContent.trim();
        const sectionId = this.generateSectionId(headingText);

        // Get text content following this heading until the next heading
        let textContent = "";
        let nextElement = heading.nextElementSibling;
        while (nextElement && !nextElement.matches("h1, h2, h3, h4, h5, h6")) {
          textContent += nextElement.textContent + " ";
          nextElement = nextElement.nextElementSibling;
        }

        this.searchData.push({
          id: searchId++,
          chapterSlug: chapter.slug,
          chapterTitle: chapter.title,
          heading: headingText,
          text: textContent.trim(),
          sectionId: sectionId,
        });
      });
    }

    this.searchIndex.addAll(this.searchData);
  }

  setupSearch() {
    if (!this.searchInput || !this.searchResults) return;

    let searchTimeout;
    this.searchInput.addEventListener("input", (e) => {
      clearTimeout(searchTimeout);
      const query = e.target.value.trim();

      if (query.length < 2) {
        this.searchResults.classList.remove("show");
        return;
      }

      searchTimeout = setTimeout(() => {
        this.performSearch(query);
      }, 300);
    });

    // Hide search results when clicking outside
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".toc-search")) {
        this.searchResults.classList.remove("show");
      }
    });
  }

  performSearch(query) {
    if (!this.searchIndex) return;

    try {
      const results = this.searchIndex.search(query, {
        limit: 10,
        fuzzy: 0.2,
        prefix: true,
      });

      this.renderSearchResults(results);
    } catch (error) {
      console.error("Search error:", error);
      this.searchResults.classList.remove("show");
    }
  }

  renderSearchResults(results) {
    if (results.length === 0) {
      this.searchResults.innerHTML =
        '<div class="search-result-item"><div class="result-title">No results found</div></div>';
      this.searchResults.classList.add("show");
      return;
    }

    const resultsHTML = results
      .map((result) => {
        const item = this.searchData.find((d) => d.id === result.id);
        if (!item) return "";

        const contextText =
          item.text.length > 100
            ? item.text.substring(0, 100) + "..."
            : item.text;

        return `
        <div class="search-result-item" data-chapter="${item.chapterSlug}" data-section="${item.sectionId}">
          <div class="result-title">${item.heading}</div>
          <div class="result-context">${item.chapterTitle}${contextText ? " - " + contextText : ""}</div>
        </div>
      `;
      })
      .join("");

    this.searchResults.innerHTML = resultsHTML;
    this.searchResults.classList.add("show");

    // Add click handlers for search results
    this.searchResults
      .querySelectorAll(".search-result-item")
      .forEach((item) => {
        item.addEventListener("click", () => {
          const chapterSlug = item.getAttribute("data-chapter");
          const sectionId = item.getAttribute("data-section");

          this.loadChapter(chapterSlug).then(() => {
            if (sectionId && sectionId !== "null") {
              // Update URL to include both chapter and section
              window.location.hash = `${chapterSlug}#${sectionId}`;

              setTimeout(() => this.scrollToSection(sectionId), 100);
            } else {
              // Just chapter navigation
              window.location.hash = chapterSlug;
            }
          });

          this.searchResults.classList.remove("show");
          this.searchInput.value = "";
        });
      });
  }

  setupSectionScrollTracking(slug) {
    // Remove any existing scroll listeners
    if (this.scrollListener) {
      this.docContainer.removeEventListener("scroll", this.scrollListener);
    }

    // Create new scroll listener
    this.scrollListener = () => {
      const headings = this.docContainer.querySelectorAll("h2, h3, h4");
      const sectionsContainer = document.getElementById(`sections-${slug}`);
      if (!sectionsContainer) return;

      let activeSection = null;
      const containerRect = this.docContainer.getBoundingClientRect();
      const containerTop = containerRect.top;

      // Find the heading that's currently in view
      headings.forEach((heading) => {
        const headingRect = heading.getBoundingClientRect();
        const headingTop = headingRect.top - containerTop;

        // Consider a heading active if it's near the top of the container
        // Account for our scroll offset to match the actual scroll behavior
        if (
          headingTop >= -this.SECTION_SCROLL_OFFSET &&
          headingTop <= this.SECTION_SCROLL_OFFSET + 20
        ) {
          activeSection = heading.id;
        }
      });

      // If no heading is in the ideal position, find the last one that's above the viewport
      if (!activeSection) {
        for (let i = headings.length - 1; i >= 0; i--) {
          const heading = headings[i];
          const headingRect = heading.getBoundingClientRect();
          const headingTop = headingRect.top - containerTop;

          // Use our scroll offset here too for consistency
          if (headingTop <= this.SECTION_SCROLL_OFFSET) {
            activeSection = heading.id;
            break;
          }
        }
      }

      // Update active section in TOC
      sectionsContainer.querySelectorAll(".section-link").forEach((link) => {
        link.classList.remove("active");
      });

      if (activeSection) {
        const activeLink = sectionsContainer.querySelector(
          `[data-section="${activeSection}"]`,
        );
        if (activeLink) {
          activeLink.classList.add("active");
        }
      }
    };

    // Add the scroll listener
    this.docContainer.addEventListener("scroll", this.scrollListener);

    // Initial call to set active section
    setTimeout(() => this.scrollListener(), 100);
  }

  setupNavigation() {
    // Handle browser back/forward navigation
    window.addEventListener("hashchange", () => {
      const hash = window.location.hash.substring(1);
      this.handleHashNavigation(hash);
    });

    // Handle keyboard navigation
    document.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft" && e.ctrlKey) {
        // Ctrl + Left Arrow - Previous chapter
        if (this.currentChapterIndex > 0) {
          const prevChapter = this.chapters[this.currentChapterIndex - 1];
          this.loadChapter(prevChapter.slug);
          window.location.hash = prevChapter.slug;
        }
      } else if (e.key === "ArrowRight" && e.ctrlKey) {
        // Ctrl + Right Arrow - Next chapter
        if (this.currentChapterIndex < this.chapters.length - 1) {
          const nextChapter = this.chapters[this.currentChapterIndex + 1];
          this.loadChapter(nextChapter.slug);
          window.location.hash = nextChapter.slug;
        }
      }
    });
  }

  handleHashNavigation(hash) {
    if (!hash) return;

    // Check if hash contains both chapter and section (format: chapter#section)
    const parts = hash.split("#");
    const chapterSlug = parts[0];
    const sectionId = parts[1];

    if (!this.chapters.find((ch) => ch.slug === chapterSlug)) return; // Invalid chapter slug in hash, ignore

    const currentSlug = this.chapters[this.currentChapterIndex]?.slug;

    if (chapterSlug === currentSlug) {
      // Already on this chapter — just scroll, don't reload (preserves accordion state)
      if (sectionId) {
        this.scrollToSection(sectionId);
      }
    } else {
      this.loadChapter(chapterSlug).then(() => {
        if (sectionId) {
          setTimeout(() => this.scrollToSection(sectionId), 100);
        }
      });
    }
  }

  // Smoothly scrolls the doc container to the given section heading,
  // leaving SECTION_SCROLL_OFFSET of space above it.
  scrollToSection(sectionId) {
    const targetElement = document.getElementById(sectionId);
    if (targetElement) {
      const elementTop = targetElement.offsetTop;
      const scrollTop = elementTop - this.SECTION_SCROLL_OFFSET;
      this.docContainer.scrollTo({ top: scrollTop, behavior: "smooth" });
    }
  }

  hideLoadingOverlay() {
    if (this.loadingOverlay) {
      setTimeout(() => {
        this.loadingOverlay.classList.add("hidden");
        setTimeout(() => {
          this.loadingOverlay.remove();
        }, 500);
      }, 1000);
    }
  }
}

// Lets the user drag the sidebar wider so long TOC entries are easier to read.
// The default width (14.5rem from scss/sidebar.scss) is used as the minimum.
function initSidebarResize() {
  const sidebar = document.getElementById("sidebar");
  if (!sidebar) return;

  const minWidth = sidebar.offsetWidth;
  const maxWidth = 600;

  const handle = document.createElement("div");
  handle.id = "sidebar-resize-handle";
  sidebar.after(handle);

  let isResizing = false;

  handle.addEventListener("mousedown", (e) => {
    isResizing = true;
    document.body.style.cursor = "ew-resize";
    document.body.style.userSelect = "none";
    e.preventDefault();
  });

  document.addEventListener("mousemove", (e) => {
    if (!isResizing) return;
    const sidebarLeft = sidebar.getBoundingClientRect().left;
    const newWidth = Math.min(
      Math.max(e.clientX - sidebarLeft, minWidth),
      maxWidth,
    );
    sidebar.style.flexBasis = `${newWidth}px`;
  });

  document.addEventListener("mouseup", () => {
    if (isResizing) {
      isResizing = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
  });
}

// Initialize the documentation app when DOM is loaded
document.addEventListener("DOMContentLoaded", async () => {
  // Set up translations first
  makeActiveInNav("/documentation");
  initSidebarResize();
  // Then initialize the app
  new DocumentationApp();
});
