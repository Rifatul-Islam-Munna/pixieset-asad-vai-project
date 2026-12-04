export type DashboardHelpContent = { title: string; description: string; steps: string[] };

const help: Record<string, DashboardHelpContent> = {
  "email-templates": { title: "Email Templates", description: "Create reusable emails for gallery delivery and marketing.", steps: [
    "Open My Templates and click Create Template, or open Pre-built Templates and choose Customize & Save.",
    "Change the Studio / Brand Name, subject, message, button and optional image. The live preview updates as you type.",
    "Keep Collection URL to reuse the template with different galleries. Or search for a specific collection to insert its URL.",
    "Save Template to keep it in your account. Click Use Template to open the campaign editor, or select it from a collection's Marketing section or Share page.",
  ] },
  "campaign": { title: "Send an email", description: "Choose the email content, link and recipients before sending.", steps: [
    "Edit the studio name, subject, message and design. Search the collection picker to fill the gallery link, or paste your own link.",
    "Open Recipients, choose the relevant contact group, and select only the people who should receive this email.",
    "For promotions, use opted-in marketing subscribers. Gallery access and participant lists are for gallery-related service messages.",
    "Send Test to check your email, then review your selected recipients and click Send Now. Save as My Template if you want to reuse this design.",
  ] },
  "collection": { title: "Manage a collection", description: "Upload, design, deliver and manage one gallery.", steps: [
    "Use Photos to upload originals, create sets, and organize photos.",
    "Use Design to choose a cover, edit its text and select a Greek or other compatible cover font. Save the design and open the public preview.",
    "Use Settings to manage General, Privacy, Email Access, PIN, Download, Favorite and Store options.",
    "Open Settings > Marketing to select an email template and send gallery updates to registered visitors or marketing emails to opted-in subscribers.",
    "Publish the gallery when it is ready. Use its public link to share with clients.",
  ] },
  "collection-marketing": { title: "Collection Marketing", description: "Send an email about this gallery without searching for it again.", steps: [
    "Click Send Email and choose a saved or pre-built template.",
    "The current gallery link is filled automatically in the email editor.",
    "In Recipients choose Marketing subscribers for promotions, Email access / assigned clients for delivery notices, or Gallery participants for gallery-related updates.",
    "Select all matching contacts or choose individuals. Send a test and review the list before sending.",
  ] },
  "collections": { title: "Galleries", description: "Create and organize your client collections.", steps: ["Create a gallery and enter its name and category.", "Open a gallery to upload photos, organize sets, and edit the cover.", "Publish it and share the link when ready."] },
  "library": { title: "Photo Library", description: "Find and manage photos across your galleries.", steps: ["Search or filter photos.", "Open a photo to preview it, then navigate with the left and right arrows.", "Use available photo actions to manage or download originals."] },
  "starred": { title: "Starred photos", description: "Keep your important photos easy to find.", steps: ["Star photos from a gallery or library.", "Open Starred to view your selection.", "Open a photo for preview or remove its star when no longer needed."] },
  "homepage": { title: "Homepage and subdomains", description: "Manage your public photography website.", steps: ["Edit your studio branding and homepage settings.", "To add a subdomain, enter a site name and review the generated address.", "Save your changes, then click Open Homepage or a public URL to view it in a new tab."] },
  "album-design": { title: "Album Designer", description: "Create and organize photo album layouts.", steps: ["Choose a collection and start an album.", "Arrange photos and customize the pages.", "Save and review the result before sharing or exporting."] },
  "blog": { title: "Blog", description: "Manage articles on your public homepage.", steps: ["Create a post and enter a title and content.", "Add a cover and review its public URL.", "Save a draft or publish the post when ready."] },
  "bookings": { title: "Bookings", description: "Manage photography bookings.", steps: ["Review booking requests and upcoming sessions.", "Open a booking to check its details and update its status.", "Manage your booking settings and availability where offered."] },
  "marketing": { title: "Marketing", description: "Manage campaigns, contact lists and automations.", steps: ["Open Email Templates in the sidebar to create a reusable design.", "Create a campaign or schedule one for a future date.", "Use Contacts to organize opted-in recipients and Automations for recurring or gallery-triggered messages."] },
  "automations": { title: "Email automations", description: "Send saved email designs when an event occurs.", steps: ["Create an automation and select its trigger.", "Choose a template, gallery scope and timing.", "Review the settings and enable the automation. You can pause or edit it later."] },
  "contacts": { title: "Contacts", description: "Organize the recipients of your emails.", steps: ["Review and search your saved contacts.", "Import or add contacts who have agreed to receive marketing emails.", "Use categories to select the right audience when creating a campaign."] },
  "settings": { title: "Settings", description: "Customize your studio's defaults and preferences.", steps: ["Choose a settings tab for branding, watermarks, presets, people, preferences or integrations.", "Update the fields and use Save where shown.", "Review a gallery to confirm the changes you expect."] },
  "branding": { title: "Branding", description: "Set the studio identity used in your galleries and emails.", steps: ["Set the studio name, logo and accent color.", "Save your branding.", "You can override the studio name independently in an email template."] },
  "watermark": { title: "Watermarks", description: "Manage text and image watermarks.", steps: ["Create a watermark or edit a saved one.", "Choose its position, size and opacity.", "Save it, then select it in the appropriate gallery or preset."] },
  "presets": { title: "Gallery presets", description: "Reuse gallery configuration.", steps: ["Create or edit a preset.", "Set design, general and download preferences.", "Save it and select it when creating a new gallery."] },
  "storage": { title: "Storage", description: "Review your storage and plan.", steps: ["Check your used space and plan limits.", "Manage galleries and files you no longer need.", "Review available upgrade options if more storage is required."] },
  "account": { title: "Account", description: "Manage your account information.", steps: ["Review your personal and business details.", "Edit your information and save the changes.", "Use account and billing controls to manage your plan."] },
  "store-gallery": { title: "Store Gallery", description: "Manage your online photo store.", steps: ["Configure your products, pricing, tax and shipping settings.", "Review orders and customers.", "Enable the store in the appropriate client gallery when ready."] },
  "mobile-gallery": { title: "Mobile Gallery App", description: "Create a mobile-first gallery for clients.", steps: ["Create or open a mobile gallery.", "Customize its appearance and photos.", "Preview and share the app link with your clients."] },
  "studio-management": { title: "Studio Manager", description: "Manage your studio workflow.", steps: ["Choose projects, contacts, bookings, payments or documents from the navigation.", "Open an existing record or create a new one.", "Save your changes and review the status in your workspace."] },
  "overview": { title: "Dashboard overview", description: "Switch between the tools available in your studio.", steps: ["Choose Client Gallery to manage photo collections.", "Use Store Gallery, Mobile Gallery App or Studio Manager for their respective workflows.", "The product switcher is available throughout the dashboard."] },
  "dashboard": { title: "Studio dashboard", description: "View your account and gallery activity.", steps: ["Use the sidebar to open galleries, your library, homepage or email templates.", "Review activity and available features.", "Use the product switcher to access your other studio tools."] },
  "support": { title: "Support", description: "Get help with your account.", steps: ["Open the available support options.", "Describe the issue and include the affected gallery or page.", "Do not share passwords or private access codes."] },
};

export function dashboardHelpForPath(pathname: string, campaignOpen = false): DashboardHelpContent {
  if (campaignOpen) return help.campaign;
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] === "dashboard" && parts[2] === "collections" && parts.length > 3) return help.collection;
  if (parts[2] === "marketing") return help[parts[3] || "marketing"] ?? help.marketing;
  if (parts[2] === "settings") return help[parts[3] || "settings"] ?? help.settings;
  if (parts[1] === "studio-management" || parts[1] === "mobile-gallery" || parts[1] === "store-gallery") return help[parts[1]];
  return help[parts[2] || parts[1]] ?? help.dashboard;
}

export function collectionMarketingHelp() { return help["collection-marketing"]; }
