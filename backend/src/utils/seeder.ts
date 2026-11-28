import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from './logger';
import { Service } from '../models/Service';
import { Industry } from '../models/Industry';
import { Client } from '../models/Client';
import { Office } from '../models/Office';
import { Settings } from '../models/Settings';

export type SeedUpdatePolicy = 'insert-only' | 'overwrite';

export interface SeedExecutionOptions {
  allowProduction?: boolean;
  updatePolicy?: SeedUpdatePolicy;
  dryRun?: boolean;
}

export interface MigrationPlanCollectionSummary {
  collection: 'services' | 'industries' | 'clients' | 'offices' | 'settings';
  targetCount: number;
  existingMatchedCount: number;
  missingInsertCount: number;
  duplicateKeysDetected: string[];
  policy: SeedUpdatePolicy;
}

export interface MigrationDryRunSummary {
  dryRun: true;
  policy: SeedUpdatePolicy;
  databaseTarget: string;
  targetEnvironment: 'local' | 'remote-or-production-explicitly-authorized';
  collections: MigrationPlanCollectionSummary[];
}

function getRedactedDatabaseTarget(uri: string | undefined): string {
  if (!uri || !uri.trim()) return 'unconfigured';
  try {
    const trimmed = uri.trim();
    const afterScheme = trimmed.replace(/^mongodb(?:\+srv)?:\/\//i, '');
    const hostAndDb = afterScheme.includes('@') ? afterScheme.split('@')[1] || '' : afterScheme;
    return hostAndDb.split('?')[0] || 'configured-cluster';
  } catch {
    return 'configured-cluster';
  }
}

const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Checks whether a MongoDB URI points to a remote/Atlas cluster rather than local dev.
 */
export function isRemoteDatabaseUri(uri: string | undefined): boolean {
  if (!uri) return false;
  const trimmed = uri.trim();
  if (trimmed.startsWith('mongodb+srv://')) {
    return true;
  }
  const withoutScheme = trimmed.replace(/^mongodb:\/\//i, '');
  const hostSection = withoutScheme.includes('@')
    ? withoutScheme.split('@')[1] || ''
    : withoutScheme;
  const hosts = (hostSection.split('/')[0] || '').split(',').map((h) => h.split(':')[0].trim().toLowerCase());
  return hosts.some((host) => Boolean(host) && !LOCAL_DB_HOSTS.has(host));
}

/**
 * Prevents accidental database seed execution in production or against remote/Atlas clusters.
 * Requires an explicit runtime confirmation (`--confirm-production` CLI flag or `{ allowProduction: true }`).
 * Never reads persistent environment flags so production authorization cannot leak from `.env`.
 */
export function assertSafeSeedEnvironment(options: SeedExecutionOptions = {}): void {
  const isProdNodeEnv = process.env.NODE_ENV === 'production';
  const isRemoteUri = isRemoteDatabaseUri(process.env.MONGODB_URI);

  if (!isProdNodeEnv && !isRemoteUri) {
    return;
  }

  const cliConfirmed = process.argv.includes('--confirm-production');
  if (!options.allowProduction && !cliConfirmed) {
    throw new Error(
      'Production/remote seeding blocked: pass --confirm-production to explicitly authorize execution against production or remote MongoDB Atlas.'
    );
  }
}

export async function inspectMigrationPlan(
  options: SeedExecutionOptions = {}
): Promise<MigrationDryRunSummary> {
  assertSafeSeedEnvironment(options);
  const updatePolicy: SeedUpdatePolicy = options.updatePolicy ?? 'insert-only';
  const targetEnvironment =
    process.env.NODE_ENV === 'production' || isRemoteDatabaseUri(process.env.MONGODB_URI)
      ? 'remote-or-production-explicitly-authorized'
      : 'local';

  const serviceSlugs = [
    'public-relations',
    'media-relations',
    'corporate-communications',
    'reputation-management',
    'thought-leadership',
    'content-development',
    'crisis-communications',
    'brand-positioning',
    'digital-communications',
  ];
  const industrySlugs = officialIndustriesData.map((i) => i.slug);
  const clientSlugs = officialClientsData.map((c) => c.slug);

  const countDuplicates = (values: string[]): string[] => {
    const counts = new Map<string, number>();
    for (const v of values) {
      counts.set(v, (counts.get(v) || 0) + 1);
    }
    return Array.from(counts.entries())
      .filter(([, count]) => count > 1)
      .map(([key]) => key);
  };

  const [existingServices, existingIndustries, existingClients, existingOffices, existingSettingsCount] =
    await Promise.all([
      Service.find({ slug: { $in: serviceSlugs } }).select('slug').lean(),
      Industry.find({ slug: { $in: industrySlugs } }).select('slug').lean(),
      Client.find({ slug: { $in: clientSlugs } }).select('slug').lean(),
      Office.find({ name: 'Faridabad Headquarters' }).select('name').lean(),
      Settings.countDocuments(),
    ]);

  const serviceMatched = new Set(existingServices.map((d) => String(d.slug)));
  const industryMatched = new Set(existingIndustries.map((d) => String(d.slug)));
  const clientMatched = new Set(existingClients.map((d) => String(d.slug)));

  return {
    dryRun: true,
    policy: updatePolicy,
    databaseTarget: getRedactedDatabaseTarget(process.env.MONGODB_URI),
    targetEnvironment,
    collections: [
      {
        collection: 'services',
        targetCount: serviceSlugs.length,
        existingMatchedCount: serviceMatched.size,
        missingInsertCount: serviceSlugs.filter((s) => !serviceMatched.has(s)).length,
        duplicateKeysDetected: countDuplicates(existingServices.map((d) => String(d.slug))),
        policy: updatePolicy,
      },
      {
        collection: 'industries',
        targetCount: industrySlugs.length,
        existingMatchedCount: industryMatched.size,
        missingInsertCount: industrySlugs.filter((s) => !industryMatched.has(s)).length,
        duplicateKeysDetected: countDuplicates(existingIndustries.map((d) => String(d.slug))),
        policy: updatePolicy,
      },
      {
        collection: 'clients',
        targetCount: clientSlugs.length,
        existingMatchedCount: clientMatched.size,
        missingInsertCount: clientSlugs.filter((s) => !clientMatched.has(s)).length,
        duplicateKeysDetected: countDuplicates(existingClients.map((d) => String(d.slug))),
        policy: updatePolicy,
      },
      {
        collection: 'offices',
        targetCount: 1,
        existingMatchedCount: existingOffices.length > 0 ? 1 : 0,
        missingInsertCount: existingOffices.length > 0 ? 0 : 1,
        duplicateKeysDetected: countDuplicates(existingOffices.map((d) => String(d.name))),
        policy: 'insert-only',
      },
      {
        collection: 'settings',
        targetCount: 1,
        existingMatchedCount: existingSettingsCount > 0 ? 1 : 0,
        missingInsertCount: existingSettingsCount > 0 ? 0 : 1,
        duplicateKeysDetected: existingSettingsCount > 1 ? ['Settings singleton (>1 docs)'] : [],
        policy: 'insert-only',
      },
    ],
  };
}

export async function seedDatabase(options: SeedExecutionOptions = {}): Promise<void> {
  assertSafeSeedEnvironment(options);
  if (options.dryRun) {
    const plan = await inspectMigrationPlan(options);
    logger.info('[SEED DRY-RUN SUMMARY]: Zero database writes performed.', plan);
    return;
  }
  const updatePolicy: SeedUpdatePolicy = options.updatePolicy ?? 'insert-only';
  logger.info(`Starting database seeding with official Kalka Co. records (policy=${updatePolicy})...`);

  // 1. Official 9 Services
  const servicesData = [
    {
      name: 'Public Relations',
      slug: 'public-relations',
      shortDescription: 'Strategic communications campaigns, narrative architecture, and institutional reputation building.',
      description: 'Strategic public relations advisory designed for corporate institutions, brands, and leadership teams navigating dynamic stakeholder environments.',
      capabilities: ['Narrative Architecture', 'Institutional PR', 'Stakeholder Communications'],
      process: [
        { step: 1, title: 'Discovery & Audit', description: 'Comprehensive footprint and stakeholder perception analysis.' },
        { step: 2, title: 'Strategic Architecture', description: 'Formulation of core narrative pillars.' },
        { step: 3, title: 'Execution & Distribution', description: 'Engagement across key public touchpoints.' },
      ],
      relatedIndustries: ['corporate-organizations', 'real-estate', 'infrastructure'],
      featured: true,
      displayOrder: 1,
      status: 'published' as const,
    },
    {
      name: 'Media Relations',
      slug: 'media-relations',
      shortDescription: 'Targeted editorial positioning, press interactions, and proactive narrative management across tier-one media.',
      description: 'Disciplined media engagement connecting organizational milestones with national and global business press.',
      capabilities: ['Editorial Placement', 'Press Interactions', 'Media Briefings'],
      process: [
        { step: 1, title: 'Target Mapping', description: 'Identifying key editorial beats and journalists.' },
        { step: 2, title: 'Angle Formulation', description: 'Developing data-backed, newsworthy narratives.' },
        { step: 3, title: 'Briefing Facilitation', description: 'Coordinating high-value editorial interactions.' },
      ],
      relatedIndustries: ['corporate-organizations', 'startups', 'hospitality'],
      featured: true,
      displayOrder: 2,
      status: 'published' as const,
    },
    {
      name: 'Corporate Communications',
      slug: 'corporate-communications',
      shortDescription: 'Internal and external messaging alignment, stakeholder engagement, and executive communications.',
      description: 'Rigorous communication frameworks ensuring organizational coherence across internal teams, shareholders, and partners.',
      capabilities: ['Executive Messaging', 'Shareholder Letters', 'Internal Alignment'],
      process: [
        { step: 1, title: 'Alignment Review', description: 'Assessing internal and external communications touchpoints.' },
        { step: 2, title: 'Framework Design', description: 'Establishing consistent messaging standards.' },
        { step: 3, title: 'Operational Rollout', description: 'Deployment across organizational communication channels.' },
      ],
      relatedIndustries: ['corporate-organizations', 'infrastructure', 'healthcare'],
      featured: true,
      displayOrder: 3,
      status: 'published' as const,
    },
    {
      name: 'Reputation Management',
      slug: 'reputation-management',
      shortDescription: 'Long-term corporate standing protection, sentiment tracking, and risk mitigation strategies.',
      description: 'Comprehensive strategies to insulate brand equity and preserve enterprise trust over decades.',
      capabilities: ['Perception Tracking', 'Reputation Audits', 'Stakeholder Trust Restoration'],
      process: [
        { step: 1, title: 'Vulnerability Analysis', description: 'Scanning public and regulatory risk surfaces.' },
        { step: 2, title: 'Governance Protocol', description: 'Implementing proactive narrative safeguards.' },
        { step: 3, title: 'Continuous Review', description: 'Ongoing monitoring and sentiment recalibration.' },
      ],
      relatedIndustries: ['real-estate', 'corporate-organizations', 'education'],
      featured: true,
      displayOrder: 4,
      status: 'published' as const,
    },
    {
      name: 'Thought Leadership',
      slug: 'thought-leadership',
      shortDescription: 'C-suite positioning, strategic op-eds, white papers, and keynote speaking management.',
      description: 'Transforming executive knowledge and organizational breakthroughs into industry-shaping insights.',
      capabilities: ['Op-Ed Development', 'Keynote Placement', 'Industry Commentary'],
      process: [
        { step: 1, title: 'Executive Voice Discovery', description: 'Extracting differentiated viewpoints and expertise.' },
        { step: 2, title: 'Content Crafting', description: 'Drafting authoritative essays and papers.' },
        { step: 3, title: 'Platform Distribution', description: 'Placing commentary in leading publications.' },
      ],
      relatedIndustries: ['professional-services', 'startups', 'corporate-organizations'],
      featured: true,
      displayOrder: 5,
      status: 'published' as const,
    },
    {
      name: 'Content Development',
      slug: 'content-development',
      shortDescription: 'High-impact press releases, company profiles, briefing books, and corporate narratives.',
      description: 'Publishing-grade corporate content drafted with editorial rigor and clear positioning.',
      capabilities: ['Press Releases', 'Corporate Dossiers', 'Briefing Books'],
      process: [
        { step: 1, title: 'Information Extraction', description: 'Gathering verifiable data and milestones.' },
        { step: 2, title: 'Editorial Drafting', description: 'Precision writing adhering to journalistic standards.' },
        { step: 3, title: 'Quality Assurance', description: 'Rigorous fact-checking and executive sign-off.' },
      ],
      relatedIndustries: ['retail', 'hospitality', 'corporate-organizations'],
      featured: false,
      displayOrder: 6,
      status: 'published' as const,
    },
    {
      name: 'Crisis Communications',
      slug: 'crisis-communications',
      shortDescription: 'Immediate crisis response protocols, issue containment, media management, and narrative restoration.',
      description: 'Critical communications management during regulatory probes, legal proceedings, and public crises.',
      capabilities: ['Rapid Response Unit', 'Incident Moratoriums', 'Stakeholder Briefings'],
      process: [
        { step: 1, title: 'Containment', description: 'Immediate situational evaluation and protocol initiation.' },
        { step: 2, title: 'Statement Architecture', description: 'Evidence-backed factual framing.' },
        { step: 3, title: 'Restoration', description: 'Long-term reputation stabilization.' },
      ],
      relatedIndustries: ['real-estate', 'infrastructure', 'healthcare'],
      featured: true,
      displayOrder: 7,
      status: 'published' as const,
    },
    {
      name: 'Brand Positioning',
      slug: 'brand-positioning',
      shortDescription: 'Market differentiation, brand identity narrative development, and competitive repositioning.',
      description: 'Distilling complex value propositions into compelling, memorable market identities.',
      capabilities: ['Brand Differentiation', 'Competitive Audits', 'Value Proposition Architecture'],
      process: [
        { step: 1, title: 'Competitive Mapping', description: 'Analyzing market landscape and positioning whitespace.' },
        { step: 2, title: 'Core Framing', description: 'Crafting brand pillars and distinct value propositions.' },
        { step: 3, title: 'Go-to-Market Rollout', description: 'Deploying updated positioning across all touchpoints.' },
      ],
      relatedIndustries: ['retail', 'hospitality', 'startups'],
      featured: false,
      displayOrder: 8,
      status: 'published' as const,
    },
    {
      name: 'Digital Communications',
      slug: 'digital-communications',
      shortDescription: 'Online presence management, digital PR strategies, and digital reputation protection.',
      description: 'Strategic digital narrative alignment across professional networks, knowledge graphs, and digital media.',
      capabilities: ['Digital PR', 'Executive Social Governance', 'Search & Knowledge Alignment'],
      process: [
        { step: 1, title: 'Digital Audit', description: 'Assessing search results and digital footprint.' },
        { step: 2, title: 'Channel Optimization', description: 'Aligning digital channels with core messaging.' },
        { step: 3, title: 'Distribution', description: 'Syndicating strategic announcements across digital ecosystems.' },
      ],
      relatedIndustries: ['startups', 'retail', 'education'],
      featured: false,
      displayOrder: 9,
      status: 'published' as const,
    },
  ];

  for (const item of servicesData) {
    const updatePayload = updatePolicy === 'overwrite' ? { $set: item } : { $setOnInsert: item };
    await Service.findOneAndUpdate({ slug: item.slug }, updatePayload, {
      upsert: true,
      new: true,
      runValidators: true,
    });
  }
  logger.info(`Processed ${servicesData.length} official services (policy=${updatePolicy})`);

  // 2. Official 10 Industries
  await seedIndustries(options);

  // 3. Official 8 Approved Clients
  await seedClients(options);

  // 4. Official Headquarters Office (insert-only default to preserve admin customizations)
  const officesData = [
    {
      name: 'Faridabad Headquarters',
      city: 'Faridabad',
      country: 'India',
      address: 'Faridabad, Haryana 121003',
      phone: '+91 87450 01570 / +91 76830 15257',
      email: 'kalkacomediaconsultancy@gmail.com',
      isHeadquarters: true,
      displayOrder: 1,
      status: 'published' as const,
    },
  ];

  for (const item of officesData) {
    await Office.findOneAndUpdate(
      { name: item.name },
      { $setOnInsert: item },
      { upsert: true, new: true, runValidators: true }
    );
  }
  logger.info(`Ensured ${officesData.length} default office records`);

  // 5. Official Settings (insert-only defaults so customized Settings records are never overwritten)
  await Settings.findOneAndUpdate(
    {},
    {
      $setOnInsert: {
        siteName: 'Kalka Co. Media Consultancy',
        siteTagline: 'Strategic Communication. Lasting Impact.',
        contactEmail: 'kalkacomediaconsultancy@gmail.com',
        contactPhone: '+91 87450 01570 / +91 76830 15257',
        primaryOffice: 'Faridabad, Haryana 121003',
        socialLinks: {},
        seoDefaults: {
          title: 'Kalka Co. Media Consultancy — Strategic Communication. Lasting Impact.',
          description:
            'Kalka Co. Media Consultancy is a strategic communications and public relations consultancy focused on helping businesses, brands, organizations and industry leaders build visibility, strengthen reputation and create meaningful engagement through strategic communication, media relations and reputation management.',
        },
        isMaintenanceMode: false,
      },
    },
    { upsert: true, new: true, runValidators: true }
  );
  logger.info('Ensured default company settings (customized settings preserved)');

  logger.info('Official database seeding completed successfully.');
}

export const officialClientsData = [
  {
    name: 'Keventers',
    slug: 'keventers',
    industry: 'Retail & Hospitality',
    shortDescription: 'Associated client advised under strategic communications mandate.',
    description: 'Associated client advised under strategic communications mandate.',
    services: [],
    featured: true,
    displayOrder: 1,
    approvalStatus: 'APPROVED' as const,
    status: 'published' as const,
  },
  {
    name: 'SS Group',
    slug: 'ss-group',
    industry: 'Real Estate',
    shortDescription: 'Associated client advised under strategic communications mandate.',
    description: 'Associated client advised under strategic communications mandate.',
    services: [],
    featured: true,
    displayOrder: 2,
    approvalStatus: 'APPROVED' as const,
    status: 'published' as const,
  },
  {
    name: 'VVIP Group',
    slug: 'vvip-group',
    industry: 'Real Estate & Infrastructure',
    shortDescription: 'Associated client advised under strategic communications mandate.',
    description: 'Associated client advised under strategic communications mandate.',
    services: [],
    featured: true,
    displayOrder: 3,
    approvalStatus: 'APPROVED' as const,
    status: 'published' as const,
  },
  {
    name: 'Jiaara Jewellery',
    slug: 'jiaara-jewellery',
    industry: 'Luxury & Retail',
    shortDescription: 'Associated client advised under strategic communications mandate.',
    description: 'Associated client advised under strategic communications mandate.',
    services: [],
    featured: true,
    displayOrder: 4,
    approvalStatus: 'APPROVED' as const,
    status: 'published' as const,
  },
  {
    name: 'Basic Alliance',
    slug: 'basic-alliance',
    industry: 'Corporate Organizations',
    shortDescription: 'Associated client advised under strategic communications mandate.',
    description: 'Associated client advised under strategic communications mandate.',
    services: [],
    featured: true,
    displayOrder: 5,
    approvalStatus: 'APPROVED' as const,
    status: 'published' as const,
  },
  {
    name: 'Bhaarat Wealth Group',
    slug: 'bhaarat-wealth-group',
    industry: 'Financial Services',
    shortDescription: 'Associated client advised under strategic communications mandate.',
    description: 'Associated client advised under strategic communications mandate.',
    services: [],
    featured: true,
    displayOrder: 6,
    approvalStatus: 'APPROVED' as const,
    status: 'published' as const,
  },
  {
    name: 'CARESY',
    slug: 'caresy',
    industry: 'Healthcare',
    shortDescription: 'Associated client advised under strategic communications mandate.',
    description: 'Associated client advised under strategic communications mandate.',
    services: [],
    featured: true,
    displayOrder: 7,
    approvalStatus: 'APPROVED' as const,
    status: 'published' as const,
  },
  {
    name: 'The Chambers of Bharat Chugh',
    slug: 'the-chambers-of-bharat-chugh',
    industry: 'Legal & Professional Services',
    shortDescription: 'Associated client advised under strategic communications mandate.',
    description: 'Associated client advised under strategic communications mandate.',
    services: [],
    featured: true,
    displayOrder: 8,
    approvalStatus: 'APPROVED' as const,
    status: 'published' as const,
  },
];

export async function seedClients(options: SeedExecutionOptions = {}): Promise<void> {
  assertSafeSeedEnvironment(options);
  if (options.dryRun) {
    await inspectMigrationPlan(options);
    logger.info('[SEED DRY-RUN]: Skipped Client writes cleanly.');
    return;
  }
  const updatePolicy: SeedUpdatePolicy = options.updatePolicy ?? 'insert-only';
  logger.info(`Seeding official Kalka Co. approved clients roster (policy=${updatePolicy})...`);
  for (const item of officialClientsData) {
    const updatePayload = updatePolicy === 'overwrite' ? { $set: item } : { $setOnInsert: item };
    await Client.findOneAndUpdate(
      { slug: item.slug },
      updatePayload,
      { upsert: true, new: true, runValidators: true }
    );
  }
  logger.info(`Processed ${officialClientsData.length} official approved clients (policy=${updatePolicy})`);
}

export const officialIndustriesData = [
  {
    name: 'Real Estate',
    slug: 'real-estate',
    description: 'High-stakes positioning for developers, commercial property portfolios, and residential masterminds.',
    relatedServices: ['public-relations', 'crisis-communications', 'reputation-management'],
    caseStudies: [],
    featured: true,
    displayOrder: 1,
    status: 'published' as const,
  },
  {
    name: 'Infrastructure',
    slug: 'infrastructure',
    description: 'Strategic communications for large-scale engineering, logistics, transport, and capital infrastructure projects.',
    relatedServices: ['corporate-communications', 'public-relations', 'crisis-communications'],
    caseStudies: [],
    featured: true,
    displayOrder: 2,
    status: 'published' as const,
  },
  {
    name: 'Corporate Organizations',
    slug: 'corporate-organizations',
    description: 'Institutional narrative architecture for conglomerates, multinational divisions, and enterprise holding companies.',
    relatedServices: ['corporate-communications', 'media-relations', 'thought-leadership'],
    caseStudies: [],
    featured: true,
    displayOrder: 3,
    status: 'published' as const,
  },
  {
    name: 'Startups',
    slug: 'startups',
    description: 'Growth-stage narrative building, milestone communications, and founder profiling for venture-backed disruptors.',
    relatedServices: ['media-relations', 'brand-positioning', 'digital-communications'],
    caseStudies: [],
    featured: true,
    displayOrder: 4,
    status: 'published' as const,
  },
  {
    name: 'Hospitality',
    slug: 'hospitality',
    description: 'Brand equity elevation and guest-sentiment management for luxury hotels, dining groups, and leisure destinations.',
    relatedServices: ['public-relations', 'brand-positioning', 'content-development'],
    caseStudies: [],
    featured: false,
    displayOrder: 5,
    status: 'published' as const,
  },
  {
    name: 'Education',
    slug: 'education',
    description: 'Institutional reputation management and stakeholder alignment for universities, academies, and ed-tech leaders.',
    relatedServices: ['reputation-management', 'corporate-communications', 'digital-communications'],
    caseStudies: [],
    featured: false,
    displayOrder: 6,
    status: 'published' as const,
  },
  {
    name: 'Retail',
    slug: 'retail',
    description: 'Consumer brand storytelling, retail network expansion announcements, and public relations for lifestyle brands.',
    relatedServices: ['brand-positioning', 'content-development', 'media-relations'],
    caseStudies: [],
    featured: false,
    displayOrder: 7,
    status: 'published' as const,
  },
  {
    name: 'Healthcare',
    slug: 'healthcare',
    description: 'Nuanced communications for hospitals, pharmaceutical groups, and diagnostic networks.',
    relatedServices: ['crisis-communications', 'corporate-communications', 'public-relations'],
    caseStudies: [],
    featured: true,
    displayOrder: 8,
    status: 'published' as const,
  },
  {
    name: 'Public Affairs',
    slug: 'public-affairs',
    description: 'Policy stakeholder alignment, public advocacy communications, and regulatory narrative framing.',
    relatedServices: ['thought-leadership', 'corporate-communications', 'crisis-communications'],
    caseStudies: [],
    featured: false,
    displayOrder: 9,
    status: 'published' as const,
  },
  {
    name: 'Professional Services',
    slug: 'professional-services',
    description: 'Credibility architecture and executive thought leadership for legal, advisory, and financial consultancies.',
    relatedServices: ['thought-leadership', 'reputation-management', 'media-relations'],
    caseStudies: [],
    featured: false,
    displayOrder: 10,
    status: 'published' as const,
  },
];

export async function seedIndustries(
  options: SeedExecutionOptions = {}
): Promise<{ processed: number; upserted: number; total: number }> {
  assertSafeSeedEnvironment(options);
  if (options.dryRun) {
    const plan = await inspectMigrationPlan(options);
    const indPlan = plan.collections.find((c) => c.collection === 'industries');
    logger.info('[SEED DRY-RUN]: Skipped Industry writes cleanly.', indPlan);
    return {
      processed: officialIndustriesData.length,
      upserted: 0,
      total: indPlan?.existingMatchedCount ?? 0,
    };
  }
  const updatePolicy: SeedUpdatePolicy = options.updatePolicy ?? 'insert-only';
  logger.info(`Starting targeted seeding for official Kalka Co. industries (policy=${updatePolicy})...`);
  let processed = 0;
  let upserted = 0;

  for (const item of officialIndustriesData) {
    processed++;
    const updatePayload = updatePolicy === 'overwrite' ? { $set: item } : { $setOnInsert: item };
    await Industry.findOneAndUpdate(
      { slug: item.slug },
      updatePayload,
      { upsert: true, new: true, runValidators: true }
    );
    upserted++;
  }

  const total = await Industry.countDocuments({ status: 'published' });
  logger.info(`Targeted industries seed complete: ${processed} processed, ${upserted} upserted/verified, final collection count: ${total}`);
  console.log(`\n========================================`);
  console.log(`INDUSTRIES SEED SUMMARY:`);
  console.log(`- Industries processed: ${processed}`);
  console.log(`- Industries created/updated: ${upserted}`);
  console.log(`- Final collection count: ${total}`);
  console.log(`========================================\n`);
  return { processed, upserted, total };
}

if (require.main === module) {
  (async () => {
    try {
      const updatePolicy: SeedUpdatePolicy = process.argv.includes('--overwrite-existing')
        ? 'overwrite'
        : 'insert-only';
      const dryRun = process.argv.includes('--dry-run');
      assertSafeSeedEnvironment();
      await connectDatabase(dryRun ? { autoIndex: false, autoCreate: false } : {});
      if (dryRun) {
        const plan = await inspectMigrationPlan({ updatePolicy, dryRun: true });
        console.log(JSON.stringify(plan, null, 2));
      } else if (process.argv.includes('--industries-only')) {
        await seedIndustries({ updatePolicy });
      } else if (process.argv.includes('--clients-only')) {
        await seedClients({ updatePolicy });
      } else {
        await seedDatabase({ updatePolicy });
      }
      await disconnectDatabase();
      process.exit(0);
    } catch (err) {
      logger.error('Seeding script failed:', err);
      process.exit(1);
    }
  })();
}
