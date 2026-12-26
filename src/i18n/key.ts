export interface Translation {
    header: {
        home: string;
        archive: string;
        about: string;
        friends: string;
        memos: string;
    };
    cover: {
        title: {
            home: string;
            archive: string;
            about: string;
            friends: string;
            memos: string;
        };
        subTitle: {
            home: string;
            archive: string;
            about: string;
            friends: string;
            memos: string;
        };
    };
    toc:string;
    category: string;
    pageNavigation: {
        previous: string;
        next: string;
        currentPage: string;
        label: string;
        goToPage: string;
    };
    button: {
        switchDarkMode: string;
        backToTop: string;
        backToBottom: string;
        meun: string;
        toc: string;
        backToComments: string;
        scrollDown: string;
    }
    search: {
        placeholder: string;
        noresult: string;
        error: string;
        label: string;
        hint: string;
        searching: string;
        results: string;
        tip: string;
        devHint: string;
        page: string;
        history: string;
        clearHistory: string;
        allCategories: string;
        suggestions: string;
    };
    license: {
        author: string;
        license: string;
        publishon: string;
    };
    blogNavi: {
        next: string;
        prev: string;
    },
    relatedPosts: {
        title: string;
    },
    readingPrefs: {
        title: string;
        size: string;
        leading: string;
        width: string;
        auto: string;
        decrease: string;
        increase: string;
        otherGroup: string;
        codeWrap: string;
        justify: string;
        reset: string;
    },
    externalLink: {
        title: string;
        note: string;
        stay: string;
        continue: string;
    },
    pagecard: {
        words: string;
        minutes: string;
        uncategorized: string;
    },
    memoCard: {
        words: string;
        minutes: string;
        readMore: string;
        collapse: string;
        empty: string;
        loading: string;
        loadingMore: string;
        loadMore: string;
        error: string;
        errorHint: string;
        retry: string;
        notConfigured: string;
    }
    privatePost: {
        lockedTitle: string;
        lockedDescription: string;
        unlockTitle: string;
        unlockHint: string;
        placeholder: string;
        unlock: string;
        unlocking: string;
        wrongAttempts: string;
        locked: string;
        lockedMinutes: string;
        unsupported: string;
        missing: string;
        noJs: string;
        devNote: {
            title: string;
            description: string;
        };
        badge: string;
    }
    privateBlock: {
        label: string;
        placeholder: string;
        unlock: string;
        unlocking: string;
        wrongAttempts: string;
        locked: string;
        lockedMinutes: string;
        missing: string;
        unsupported: string;
        noJs: string;
    }
    comments: {
        name: string;
        email: string;
        site: string;
        required: string;
        optional: string;
        welcome: string;
        comments: string;
        cancel: string;
        send: string;
        sending: string;
        reply: string;
        replyPlaceholder: string;
        loadMore: string;
        loading: string;
        loadFailed: string;
        networkError: string;
        submitSuccess: string;
        submitFailed: string;
        verificationRequired: string;
        fillRequired: string;
        nameRequired: string;
        emailRequired: string;
        contentRequired: string;
        noContent: string;
        confirmDelete: string;
        delete: string;
        deleteSuccess: string;
        deleteFailed: string;
        deleteError: string;
        characters: string;
        words: string;
        contentTooLong: string;
        replyTo: string;
        write: string;
        preview: string;
        previewError: string;
        codeFence: string;
        inlineCode: string;
        bold: string;
        italic: string;
        quote: string;
        code: string;
        link: string;
        image: string;
        list: string;
        showMoreReplies: string;
        collapseReplies: string;
        commentForm: string;
        commentList: string;
        pinned: string;
        featured: string;
        bloggerLiked: string;
        verifying: string;
        verifySuccess: string;
        verifyFailed: string;
        verifyRetry: string;
        verifyUnsupported: string;
        verifyBackendOutdated: string;
        verifyDomainBlocked: string;
        verifyCaptchaRequired: string;
        verifyLoadFailed: string;
        verifyExpired: string;
        adminKey: string;
        adminKeyPlaceholder: string;
        emoji: string;
        emojiPanel: string;
        emojiLoading: string;
        emojiLoadFailed: string;
        emojiRetry: string;
        emojiEmpty: string;
        emojiStale: string;
        emojiPartial: string;
        emojiRefresh: string;
        emojiClose: string;
        linkDormantTip: string;
        invalidEmail: string;
        emailTooLong: string;
        nameTooLong: string;
        invalidUrl: string;
        urlTooLong: string;
        like: string;
        liked: string;
        likeFailed: string;
        sortLabel: string;
        sortNewest: string;
        sortOldest: string;
        sortHottest: string;
    },
    langNote: {
        note: string;
        description: string;
    },
    draftNote: {
        warning: string;
        description: string;
    },
    page404: {
        title: string;
        subTitle: string;
        backToHome: string;
        backToPreview: string;
        errorCode: string;
        notice: string;
        randomPost: string;
        recentPosts: string;
    },
    a11y: {
        skipToContent: string;
        languageSwitcher: string;
        mobileMenu: string;
        closeMenu: string;
        previousPage: string;
        nextPage: string;
        imageViewer: string;
        previousImage: string;
        nextImage: string;
        zoomIn: string;
        zoomOut: string;
        resetZoom: string;
        closeImage: string;
        diagramViewer: string;
        expandDiagram: string;
        closeDiagram: string;
        codeView: string;
        diagramView: string;
        showCode: string;
        showDiagram: string;
    },

    themeInfo: {
        light: string;
        dark: string;
        system: string;
    }
}
