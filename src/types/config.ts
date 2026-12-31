export type SiteConfig = {
    title: string;
    subTitle: string;
    description?: string | Record<string, string>;
    rootSiteUrl?: string;

    favicon: string;

    logo?: LogoConfig;

    pageSize: number;
    toc: {
        enable: boolean;
        depth: number;
    };
    blogNavi: {
        enable: boolean;
    };
    relatedPosts?: {
        enable: boolean;
    };
    readingPrefs?: {
        enable: boolean;
    };
    readingMemory?: {
        enable: boolean;
    };
    externalLink?: {
        enable: boolean;
    };
    comments: {
        enable: boolean;
        platform: string;
        backendUrl: string;
    };
    analytics?: AnalyticsConfig;
    memos?: MemosConfig;
    theme: {
        AOS: boolean;
        LQIP: boolean;
        PhotoSwipe: boolean;
        readingProgress: boolean;
        themeReveal?: {
            enable: boolean;
        };
        imageCollage: {
            enable: boolean;
            style: "collage" | "stack";
            maxColumns: number;
            stack: {
                ratio: string;
                desktopSides: number;
                mobileSides: number;
                cardWidth: string;
                mobileCardWidth: string;
            };
        };
        postCard: {
            imageMode: "top" | "background"; 
        };
        photoCover: {
            enable: boolean;
            image: string;
            mask: number;
        };
        overlayScrollbars: {
            enable: boolean;
            autoHide: "never" | "scroll" | "move" | "leave";
            size: number;
        };
    };
    expressiveCode: {
        enable: boolean;
        theme: string;
    };
}
export type LogoConfig = {
    enable: boolean;
    image: string;
    text?: boolean;
};

export type AnalyticsConfig = {
    enable: boolean;
    script?: string;
    spaPageView?: boolean;
};

export type MemosConfig = {
    enable: boolean;
    provider: string;
    options?: MemosOptions;
};

export type MemosOptions = {
    apiUrl?: string;
    token?: string;
    filter?: string;
    pageSize?: number;
    maxPages?: number;
    [key: string]: unknown;
};

export type ProfileConfig = {
    avatar: string;
    name: string;
    description: string;
    indexPage?: string;
    startYear: number;
}

export type LicenseConfig = {
	enable: boolean;
	name: string;
	url: string;
};
