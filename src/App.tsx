import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { FixedSizeList } from 'react-window';
import { 
  Play, 
  Pause, 
  Trash2, 
  Download, 
  History as HistoryIcon, 
  Zap,
  LayoutDashboard,
  Plus,
  CheckCircle2,
  AlertCircle,
  Upload,
  Settings,
  X,
  FileText,
  Video,
  Layers,
  FileImage,
  Clock,
  Database,
  Copy,
  Check,
  Loader2,
  Eye,
  Share2,
  MoreVertical,
  ChevronRight,
  ChevronLeft,
  ArrowUp,
  Info,
  FolderPlus,
  Square,
  FileSpreadsheet,
  FileJson,
  Key,
  Star,
  Tag,
  Sparkles,
  RefreshCw,
  RefreshCcw,
  FolderCheck,
  FileCode,
  ExternalLink,
  Save,
  Edit3,
  Maximize2,
  Globe,
  Cpu,
  SlidersHorizontal,
  Bookmark,
  Minus,
  Undo2,
  Redo2,
  Shield,
  ChevronDown,
  ChevronUp,
  ZoomIn,
  ZoomOut,
  Camera,
  Film
} from 'lucide-react';
import Papa from 'papaparse';
import * as piexif from "piexifjs";
import JSZip from 'jszip';
import { 
  injectEpsMetadata, 
  createXmpPacket, 
  embedMetadataInImageBlob, 
  embedMetadataInPngBlob,
  prepareEmbeddedBlob,
  generatePhotoshopScript, 
  generateIllustratorScript,
  generateCompanionJpgBlob
} from './services/embedService';
import { StockMetadata, ApiConfig, GeneratorSettings, ApiStatus, HistoryItem, StockMarketplace } from './types';
import { generateMetadata, testApiConnection, extractEpsThumbnail, extractPsdThumbnail, extractVideoThumbnail, renderSvgThumbnail, applyTitleAndKeywordsAffixes, buildLocalSmartMetadata, enforceStockTitleWordLimits, generateVectorArtboardThumbnail, isPlaceholderVectorPreview } from './services/aiService';
import { AssetInspector } from './components/AssetInspector';
import { ExtensionsModal } from './components/ExtensionsModal';
import { MetaMasterView } from './components/MetaMasterView';
import { ContactModal } from './components/ContactModal';
import { ManageKeysModal } from './components/ManageKeysModal';
import { SettingsModal } from './components/SettingsModal';
import { AdminPanelModal } from './components/AdminPanelModal';
import { AdminLoginModal } from './components/AdminLoginModal';
import { LicenseLockScreen } from './components/LicenseLockScreen';
import { 
  checkCurrentLicenseStatus, 
  LicenseStatusResult,
  startLicenseHeartbeat,
  syncLocalKeysToServer
} from './services/licenseService';
import { cn, sanitizeFilenameForFs, sanitizeStockFilename } from './lib/utils';
import { sanitizeStockKeywords } from './services/marketplaceSanitizer';

const STORAGE_KEY = 'ai-metadata-pro-config';
const HISTORY_KEY = 'ai-metadata-pro-history';

export const SUPPORTED_STOCK_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'bmp', 'gif', 'heic', 'avif',
  'psd', 'psb',
  'eps', 'epsf', 'epsi', 'ai', 'svg', 'ps',
  'mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'
]);

export function isSupportedStockAssetFilename(filename: string = '', mimeType: string = ''): boolean {
  const lower = (filename || '').toLowerCase().trim();
  if (!lower || lower.startsWith('.') || lower === 'desktop.ini' || lower === 'thumbs.db' || lower === '.ds_store' || lower.endsWith('.crswap')) {
    return false;
  }
  if (lower.includes('.')) {
    const ext = lower.split('.').pop() || '';
    return SUPPORTED_STOCK_EXTENSIONS.has(ext);
  }
  const m = (mimeType || '').toLowerCase();
  if (m.startsWith('image/') || m.startsWith('video/') || m.includes('postscript') || m.includes('eps') || m.includes('illustrator') || m.includes('photoshop')) {
    return true;
  }
  return false;
}

export const SHUTTERSTOCK_PHOTO_CATEGORIES = [
  'Abstract',
  'Animals/Wildlife',
  'The Arts',
  'Backgrounds/Textures',
  'Beauty/Fashion',
  'Buildings/Landmarks',
  'Business/Finance',
  'Celebrities',
  'Education',
  'Food and Drink',
  'Healthcare/Medical',
  'Holidays',
  'Illustrations/Clip-Art',
  'Industrial',
  'Interiors',
  'Miscellaneous',
  'Nature',
  'Objects',
  'Parks/Outdoor',
  'People',
  'Religion',
  'Science',
  'Signs/Symbols',
  'Sports/Recreation',
  'Technology',
  'Transportation',
  'Vectors',
  'Vintage'
];

export const SHUTTERSTOCK_VIDEO_CATEGORIES = [
  'Animals/Wildlife',
  'Art',
  'Backgrounds/Textures',
  'Buildings/Landmarks',
  'Business/Finance',
  'Education',
  'Food and drink',
  'Health care',
  'Holidays',
  'Industrial',
  'Nature',
  'Objects',
  'People',
  'Religion',
  'Science',
  'Signs/Symbols',
  'Sports/Recreation',
  'Technology',
  'Transportation'
];

export const SHUTTERSTOCK_CATEGORIES = SHUTTERSTOCK_PHOTO_CATEGORIES;

export function mapToShutterstockCategory(cat: string = '', tags: string = '', isVideo: boolean = false): string {
  const trimmed = (cat || '').trim();

  if (isVideo) {
    // Exact match in video list
    const exactVid = SHUTTERSTOCK_VIDEO_CATEGORIES.find(c => c.toLowerCase() === trimmed.toLowerCase());
    if (exactVid) return exactVid;

    const text = `${trimmed} ${tags}`.toLowerCase();
    if (/animal|wildlife|bird|pet|dog|cat|fauna|fish|insect|safari/.test(text)) return 'Animals/Wildlife';
    if (/build|landmark|architect|tower|monument|city|skyline|house|urban|bridge/.test(text)) return 'Buildings/Landmarks';
    if (/busin|financ|money|trade|invest|bank|econom|offic|corporat|work/.test(text)) return 'Business/Finance';
    if (/food|drink|beverag|dish|meal|fruit|veget|cook|bak|restaur|cuisin/.test(text)) return 'Food and drink';
    if (/medic|health|doctor|patient|hospit|care|clinic|pharmac|treat/.test(text)) return 'Health care';
    if (/natur|landscap|forest|tree|sea|ocean|beach|mountain|river|sky|sun|waterfall|garden/.test(text)) return 'Nature';
    if (/peopl|person|human|man|woman|child|portrait|face|crowd|family|girl|boy/.test(text)) return 'People';
    if (/car|vehicl|traffic|road|highway|plane|train|transport|flight|drive|auto|truck/.test(text)) return 'Transportation';
    if (/sport|fit|athlet|exercis|run|train|gym|match|play|game|football|soccer/.test(text)) return 'Sports/Recreation';
    if (/sign|symbol|cross|icon|emblem|badge|arrow|warning|mark/.test(text)) return 'Signs/Symbols';
    if (/celebrat|holiday|christma|easter|new year|party|festiv/.test(text)) return 'Holidays';
    if (/industr|factor|construct|manufactur|engin|machin|build/.test(text)) return 'Industrial';
    if (/scienc|laborat|chemist|physic|biolog|research|microscop|dna/.test(text)) return 'Science';
    if (/relig|faith|church|temple|pray|mosque/.test(text)) return 'Religion';
    if (/educat|school|learn|student|univers|book|study/.test(text)) return 'Education';
    if (/comput|technolog|ai|digital|cyber|network|data|robot|screen|code|chip|software/.test(text)) return 'Technology';
    if (/art|paint|music|theatr|creativ|draw|sculptur|dance/.test(text)) return 'Art';
    // Abstract, particles, bokeh, textures, backgrounds, glowing, dark space, motion graphics
    if (/abstract|particle|glow|bokeh|light|space|texture|pattern|motion|cinematic|background|dark|energy|fluid|smoke|fire|wave/.test(text)) return 'Backgrounds/Textures';

    return 'Backgrounds/Textures';
  }

  // Image / Vector Photo list
  const exact = SHUTTERSTOCK_PHOTO_CATEGORIES.find(c => c.toLowerCase() === trimmed.toLowerCase());
  if (exact) return exact;

  const text = `${trimmed} ${tags}`.toLowerCase();
  if (/animal|wildlife|bird|pet|dog|cat|fauna|fish|insect|safari/.test(text)) return 'Animals/Wildlife';
  if (/build|landmark|architect|tower|monument|city|skyline|house|urban|bridge/.test(text)) return 'Buildings/Landmarks';
  if (/busin|financ|money|trade|invest|bank|econom|offic|corporat|work/.test(text)) return 'Business/Finance';
  if (/food|drink|beverag|dish|meal|fruit|veget|cook|bak|restaur|cuisin/.test(text)) return 'Food and Drink';
  if (/medic|health|doctor|patient|hospit|care|clinic|pharmac|treat/.test(text)) return 'Healthcare/Medical';
  if (/natur|landscap|forest|tree|sea|ocean|beach|mountain|river|sky|sun/.test(text)) return 'Nature';
  if (/peopl|person|human|man|woman|child|portrait|face|crowd|famil/.test(text)) return 'People';
  if (/car|vehicl|traffic|road|highway|plane|train|transport|flight|driv/.test(text)) return 'Transportation';
  if (/sport|fit|athlet|exercis|run|train|gym|match|play|game/.test(text)) return 'Sports/Recreation';
  if (/comput|technolog|ai|digital|cyber|network|data|robot|screen|code|chip/.test(text)) return 'Technology';
  if (/art|paint|music|theatr|creativ|draw|sculptur|cultur/.test(text)) return 'The Arts';
  if (/beaut|fashion|model|cloth|cosmet|makeup|styl|hair/.test(text)) return 'Beauty/Fashion';
  if (/celebrat|holiday|christma|easter|new year|party|festiv/.test(text)) return 'Holidays';
  if (/interi|room|furnitur|living|bedroom|kitchen|indoor/.test(text)) return 'Interiors';
  if (/industr|factor|construct|manufactur|engin|machin/.test(text)) return 'Industrial';
  if (/scienc|laborat|chemist|physic|biolog|research|microscop/.test(text)) return 'Science';
  if (/sign|symbol|icon|emblem|badge|arrow/.test(text)) return 'Signs/Symbols';
  if (/park|outdoor|garden|meadow|camp/.test(text)) return 'Parks/Outdoor';
  if (/vector|clipart|illustr/.test(text)) return 'Vectors';
  if (/abstract|concept|surreal|geometr/.test(text)) return 'Abstract';
  if (/textur|pattern|surfac|wall|wood|metal|paper/.test(text)) return 'Backgrounds/Textures';
  if (/vintag|retro|antiqu|classic|nostalg/.test(text)) return 'Vintage';
  if (/relig|faith|church|temple|pray/.test(text)) return 'Religion';
  if (/educat|school|learn|student|univers|book/.test(text)) return 'Education';

  return 'Objects';
}

export interface BulkUndoSnapshot {
  id: string;
  actionName: string;
  timestamp: number;
  files: StockMetadata[];
  fileObjects?: Record<string, File>;
}

export const DEFAULT_DEMO_FILES: StockMetadata[] = [
  {
    id: 'demo-1',
    filename: 'Breakfast_burrito_on_plate_4K_20260922234046.jpeg',
    originalFilename: 'Breakfast_burrito_on_plate_4K_20260922234046.jpeg',
    previewUrl: 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?w=600&auto=format&fit=crop&q=80',
    title: 'Breakfast burrito with scrambled eggs, bacon, and peppers o',
    keywords: 'breakfast, burrito, tortilla, scrambled eggs, bacon, red peppe',
    description: 'A warm breakfast burrito filled with scrambled eggs, melted',
    category: 'Food and drink',
    status: 'completed',
    fileType: 'image'
  },
  {
    id: 'demo-2',
    filename: 'Change_sticky_note_color_4K_20260922233843.jpeg',
    originalFilename: 'Change_sticky_note_color_4K_20260922233843.jpeg',
    previewUrl: 'https://images.unsplash.com/photo-1586075010923-2dd4570fb338?w=600&auto=format&fit=crop&q=80',
    title: 'Bright yellow square sticky note taped to a light brown wooc',
    keywords: 'sticky note, post-it, yellow paper, square, adhesive tape, mas',
    description: 'A bright yellow square sticky note is attached to a light brow',
    category: 'Objects, Backgrounds/Textures',
    status: 'completed',
    fileType: 'image'
  },
  {
    id: 'demo-3',
    filename: 'Glowing_sphere_on_reflective_sur...4K_2026092223',
    originalFilename: 'Glowing_sphere_on_reflective_sur...4K_2026092223.jpeg',
    previewUrl: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=600&auto=format&fit=crop&q=80',
    title: 'Glowing futuristic sphere on dark reflective surface neon tech concept',
    keywords: 'glowing, sphere, futuristic, technology, cyber, neon, light, abstract, reflection',
    description: 'A stunning glowing futuristic sphere reflecting on a dark glossy surface with digital cyber aesthetic.',
    category: 'Technology',
    status: 'completed',
    fileType: 'image'
  },
  {
    id: 'demo-4',
    filename: 'Harvested_wheat_field_landscape_4K_20260922232',
    originalFilename: 'Harvested_wheat_field_landscape_4K_20260922232.jpeg',
    previewUrl: 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=600&auto=format&fit=crop&q=80',
    title: 'Golden sunset over scenic rural farmland and agriculture landscape',
    keywords: 'landscape, agriculture, wheat field, sunset, scenic, country, farm, nature, harvest',
    description: 'Breathtaking panoramic view of rural wheat fields illuminated by warm golden hour sunlight.',
    category: 'Nature',
    status: 'completed',
    fileType: 'image'
  },
  {
    id: 'demo-5',
    filename: 'Jalebi_arranged_on_ceramic_plate_4K_20260922232',
    originalFilename: 'Jalebi_arranged_on_ceramic_plate_4K_20260922232.jpeg',
    previewUrl: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?w=600&auto=format&fit=crop&q=80',
    title: 'Crispy sweet golden jalebi Indian traditional festival dessert',
    keywords: 'jalebi, sweet, dessert, indian food, festival, crispy, culinary, syrup, traditional',
    description: 'Delicious spiral jalebi sweets drenched in fragrant saffron sugar syrup served on plate.',
    category: 'Food and drink',
    status: 'completed',
    fileType: 'image'
  },
  {
    id: 'demo-6',
    filename: 'Medic_touching_leg_with_veins_4K_2026092223443',
    originalFilename: 'Medic_touching_leg_with_veins_4K_2026092223443.jpeg',
    previewUrl: 'https://images.unsplash.com/photo-1579684385127-1ef15d508118?w=600&auto=format&fit=crop&q=80',
    title: 'Professional healthcare specialist examining patient during clinical checkup',
    keywords: 'medical, doctor, patient, clinical, healthcare, exam, therapy, treatment, hospital',
    description: 'Doctor conducting thorough physical medical examination in modern clean hospital room.',
    category: 'Healthcare/Medical',
    status: 'completed',
    fileType: 'image'
  },
  {
    id: 'demo-7',
    filename: 'Modeling_clay_sticks_arranged_co...4K_202609222',
    originalFilename: 'Modeling_clay_sticks_arranged_co...4K_202609222.jpeg',
    previewUrl: 'https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=600&auto=format&fit=crop&q=80',
    title: 'Vibrant colorful art modeling clay sticks organized creative craft',
    keywords: 'clay, colorful, craft, art, creative, school, education, design, handmade',
    description: 'Arrangement of bright multicolored modeling clay bars for arts, crafts, and sculpture.',
    category: 'Arts/Entertainment',
    status: 'completed',
    fileType: 'image'
  },
  {
    id: 'demo-8',
    filename: 'New_Year_text_on_table_4K_20260922233154.jpeg',
    originalFilename: 'New_Year_text_on_table_4K_20260922233154.jpeg',
    previewUrl: 'https://images.unsplash.com/photo-1467810563316-b5476525c0f9?w=600&auto=format&fit=crop&q=80',
    title: 'Sparkling festive holiday celebration party table decoration',
    keywords: 'celebration, new year, party, holiday, festival, lights, sparkling, cheers, event',
    description: 'Festive table setting with holiday decorations, glowing fairy lights, and party celebration ornaments.',
    category: 'Holidays',
    status: 'completed',
    fileType: 'image'
  },
  {
    id: 'demo-9',
    filename: 'Floral_Mandala_Ornament_Vector.eps',
    originalFilename: 'Floral_Mandala_Ornament_Vector.eps',
    previewUrl: 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?w=600&auto=format&fit=crop&q=80',
    title: 'Decorative floral mandala ornament vector illustration design',
    keywords: 'mandala, floral, ornament, vector, pattern, decorative, bohemian, symmetry, graphic',
    description: 'Detailed symmetrical decorative mandala floral ornament vector graphic for print and textile design.',
    category: 'Vectors/Illustrations',
    status: 'completed',
    fileType: 'eps'
  },
  {
    id: 'demo-10',
    filename: 'Modern_Geometric_Brand_Badge.ai',
    originalFilename: 'Modern_Geometric_Brand_Badge.ai',
    previewUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80',
    title: 'Modern geometric abstract badge vector branding graphic',
    keywords: 'badge, geometric, branding, vector, emblem, modern, graphic design, abstract, logo',
    description: 'Minimalist geometric vector badge with clean lines and gradient abstract shapes.',
    category: 'Signs/Symbols',
    status: 'completed',
    fileType: 'ai'
  }
];

// Optimized Copyable Cell Component with readable typography and slim borders
const CopyableCell = React.memo(({ value, onChange, placeholder, colorClass, isGenerating, onCopy }: any) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    if (onCopy) onCopy();
  };

  return (
    <div className="w-full h-full relative group/cell">
      <textarea 
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "w-full h-full bg-slate-900/60 hover:bg-slate-900/90 focus:bg-slate-950 text-slate-100 border border-slate-700/80 hover:border-slate-500 focus:border-blue-500 rounded px-1.5 py-0.5 text-[11px] leading-[14px] resize-none focus:ring-1 focus:ring-blue-500/40 outline-none custom-scrollbar placeholder:text-slate-500 font-medium transition-all",
          colorClass,
          isGenerating && "opacity-50 blur-[1px]"
        )}
        placeholder={placeholder}
      />
      {isGenerating && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <RefreshCw size={12} className="animate-spin text-blue-400 opacity-90" />
        </div>
      )}
      <button 
        onClick={handleCopy}
        className={cn(
          "absolute top-0.5 right-1 p-0.5 bg-slate-800 text-slate-200 border border-slate-600 rounded opacity-0 group-hover/cell:opacity-100 transition-all hover:bg-slate-700 shadow-2xs cursor-pointer z-10",
          copied && "opacity-100 bg-emerald-600 text-white border-emerald-400"
        )}
        title="Copy Content"
      >
        {copied ? <Check size={8} /> : <Copy size={8} />}
      </button>
    </div>
  );
});

// Optimized Row Component for Virtualization
const FileRow = React.memo(({ index, style, data }: any) => {
  const { files, updateFile, regenerateSingleFile, downloadWithMetadata, deleteFile, isGenerating, openErrorModal, openPreviewModal, selectedFileId, setSelectedFileId } = data;
  const file = files[index];
  if (!file) return null;

  const isSelected = selectedFileId === file.id;

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    deleteFile(file.id);
  };

  return (
    <div 
      style={style}
      onClick={() => {
        if (setSelectedFileId) setSelectedFileId(file.id);
      }}
      onDoubleClick={() => {
        if (openPreviewModal) openPreviewModal(file);
      }}
      className={cn(
        "flex flex-row w-full hover:bg-primary/5 transition-colors group items-center border-b border-border/40 bg-background cursor-pointer",
        isSelected && "bg-primary/10 border-l-4 border-l-primary ring-1 ring-inset ring-primary/20",
        file.status === 'generating' && "bg-blue-500/5"
      )}
    >
      {/* 1. Filename & Thumbnail: 18% (min 190px) */}
      <div className="w-[18%] min-w-[190px] px-1.5 py-1 border-r border-border/40 flex items-center gap-2 overflow-hidden shrink-0 h-full">
        <div 
          onClick={(e) => {
            e.stopPropagation();
            if (openPreviewModal) openPreviewModal(file);
            if (setSelectedFileId) setSelectedFileId(file.id);
          }}
          className="w-10 h-10 bg-secondary rounded border border-border/60 flex-shrink-0 overflow-hidden relative shadow-2xs cursor-pointer hover:border-primary hover:scale-105 transition-all group/thumb"
          title="Click to view full preview & metadata"
        >
          {file.previewUrl ? (
            <div className="w-full h-full relative">
              <img src={file.previewUrl} alt="" className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity" referrerPolicy="no-referrer" />
              {['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes((file.fileType || '').toLowerCase()) && (
                <span className="absolute bottom-0 right-0 text-[7px] bg-black/80 text-purple-200 px-0.5 rounded-tl font-bold leading-none">VID</span>
              )}
              {['eps', 'ai', 'svg'].includes((file.fileType || '').toLowerCase()) && (
                <span className="absolute bottom-0 right-0 text-[7px] bg-black/80 text-amber-300 px-0.5 rounded-tl font-bold leading-none">VEC</span>
              )}
              {['psd', 'psb'].includes((file.fileType || '').toLowerCase()) && (
                <span className="absolute bottom-0 right-0 text-[7px] bg-black/80 text-cyan-300 px-0.5 rounded-tl font-bold leading-none">PSD</span>
              )}
            </div>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground bg-muted/40 relative">
              {['eps', 'ai', 'svg'].includes((file.fileType || '').toLowerCase()) ? (
                <Layers size={14} className="text-amber-400 opacity-80" />
              ) : ['psd', 'psb'].includes((file.fileType || '').toLowerCase()) ? (
                <Layers size={14} className="text-cyan-400 opacity-80" />
              ) : ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes((file.fileType || '').toLowerCase()) ? (
                <Video size={14} className="text-purple-400 opacity-80" />
              ) : (
                <FileText size={15} className="text-blue-400 opacity-80" />
              )}
              <span className="text-[7px] font-bold uppercase mt-0.5 opacity-80">{file.fileType || 'FILE'}</span>
            </div>
          )}
          {(file.status === 'completed' || file.status === 'saved') && (
            <div className="absolute bottom-0.5 right-0.5 w-3 h-3 bg-emerald-500 rounded-full border border-background flex items-center justify-center shadow-xs" title="Processed">
              <CheckCircle2 size={8} className="text-white" />
            </div>
          )}
          {(file.status === 'generating' || file.status === 'retrying') && (
            <div className="absolute inset-0 bg-blue-500/30 flex items-center justify-center backdrop-blur-[1px]">
              <RefreshCw size={12} className="animate-spin text-white" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1 flex flex-col justify-center">
          <input 
            type="text"
            value={file.filename}
            onChange={(e) => updateFile(file.id, { filename: e.target.value })}
            onClick={(e) => e.stopPropagation()}
            className="text-[10px] font-bold text-foreground truncate leading-tight tracking-tight bg-transparent hover:bg-muted/40 focus:bg-background focus:ring-1 focus:ring-primary rounded-xs px-1 py-0.5 w-full outline-none transition-all cursor-text border border-transparent hover:border-border/40"
            title={file.filename}
          />
          <div className="flex items-center gap-1 mt-0.5">
            <span 
              onClick={(e) => {
                if (file.status === 'error' && file.errorMessage) {
                  e.stopPropagation();
                  openErrorModal(file.errorMessage, file.filename);
                }
              }}
              className={cn(
                "text-[7px] font-black px-1.5 py-0.2 rounded-xs uppercase tracking-widest border group relative cursor-help",
                (file.status === 'completed' || file.status === 'saved') ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40" :
                (file.status === 'generating' || file.status === 'retrying') ? "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/40 animate-pulse" :
                file.status === 'error' ? "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/40" : "bg-secondary text-foreground border-border/40"
              )}
            >
              {file.status}
              {file.status === 'error' && file.errorMessage && (
                <div className="absolute top-full left-0 mt-2 w-64 p-3 bg-background border border-red-500/50 rounded shadow-2xl text-[10px] font-bold text-red-400 z-[100] hidden group-hover:block break-words normal-case backdrop-blur-xl ring-1 ring-red-500/20">
                  <div className="flex items-center gap-2 mb-2 border-b border-red-500/20 pb-1 text-red-500">
                    <AlertCircle size={12} />
                    <span className="tracking-widest">ERROR DETAILS</span>
                  </div>
                  <div className="opacity-90 leading-relaxed">
                    {file.errorMessage}
                  </div>
                </div>
              )}
            </span>
            {file.status === 'pending' && (
              <button 
                onClick={(e) => { e.stopPropagation(); regenerateSingleFile(file.id); }}
                className="text-[7px] font-black px-1.5 py-0.2 rounded-xs uppercase tracking-wider bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-0.5 shadow-xs active:scale-95 transition-transform"
                title="Generate AI metadata for this specific file"
              >
                <Sparkles size={7} />
                <span>GEN</span>
              </button>
            )}
            {(file.status === 'error' || file.status === 'completed' || file.status === 'saved') && (
              <button 
                onClick={(e) => { e.stopPropagation(); regenerateSingleFile(file.id); }}
                className={cn(
                  "text-[6px] font-black px-1 py-0.2 rounded-xs uppercase tracking-widest transition-colors flex items-center gap-0.5 shadow-xs active:scale-95 border border-border/40",
                  file.status === 'error' ? "bg-red-600 text-white hover:bg-red-500" : "bg-primary text-primary-foreground hover:opacity-90"
                )}
                title="Re-generate AI metadata for this file"
              >
                <RefreshCw size={6} />
                {file.status === 'error' ? 'RETRY' : (file.status === 'completed' || file.status === 'saved') ? 'REGEN' : 'GEN'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. Title: 22% (min 230px) */}
      <div className="w-[22%] min-w-[230px] p-1 border-r border-border/40 h-full shrink-0">
        <CopyableCell 
          value={file.title}
          onChange={(val: string) => updateFile(file.id, { title: val })}
          placeholder="TITLE..."
          colorClass="text-foreground font-semibold"
          isGenerating={file.status === 'generating' || file.status === 'retrying'}
        />
      </div>

      {/* 3. Keywords: 26% (min 270px) */}
      <div className="w-[26%] min-w-[270px] p-1 border-r border-border/40 h-full shrink-0">
        <CopyableCell 
          value={file.keywords}
          onChange={(val: string) => updateFile(file.id, { keywords: val })}
          placeholder="KEYWORDS..."
          colorClass="text-foreground"
          isGenerating={file.status === 'generating' || file.status === 'retrying'}
        />
      </div>

      {/* 4. Description: 18% (min 190px) */}
      <div className="w-[18%] min-w-[190px] p-1 border-r border-border/40 h-full shrink-0">
        <CopyableCell 
          value={file.description}
          onChange={(val: string) => updateFile(file.id, { description: val })}
          placeholder="DESCRIPTION..."
          colorClass="text-foreground"
          isGenerating={file.status === 'generating' || file.status === 'retrying'}
        />
      </div>

      {/* 5. Category: 5% (min 65px) */}
      <div className="w-[5%] min-w-[65px] p-1 border-r border-border/40 h-full shrink-0">
        <CopyableCell 
          value={file.category}
          onChange={(val: string) => updateFile(file.id, { category: val })}
          placeholder="CATEGORY..."
          colorClass="text-foreground font-medium text-center"
          isGenerating={file.status === 'generating' || file.status === 'retrying'}
        />
      </div>

      {/* 6. KW Count & Score: 4% (min 50px) */}
      <div className="w-[4%] min-w-[50px] p-1 border-r border-border/40 h-full shrink-0 flex flex-col items-center justify-center gap-0.5">
        <span className="text-[10px] font-black text-foreground bg-secondary px-1.5 py-0.5 rounded border border-border/60 shadow-2xs">
          {file.keywords ? file.keywords.split(',').filter(Boolean).length : 0}
        </span>
        {file.keywordScore && (
          <span className="text-[8px] font-bold text-emerald-600 dark:text-emerald-400">
            {file.keywordScore}%
          </span>
        )}
      </div>

      {/* 7. Rating 5★ & SAVE: 7% (min 95px) */}
      <div className="w-[7%] min-w-[95px] px-1 py-1 h-full shrink-0 flex flex-col items-center justify-center gap-1">
        <div className="flex items-center justify-center gap-0.5">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                updateFile(file.id, { rating: star });
              }}
              className="p-0.2 hover:scale-125 transition-transform cursor-pointer"
              title={`Rating: ${file.rating !== undefined && file.rating > 0 ? file.rating : 5} Stars`}
            >
              <Star 
                size={10} 
                className={cn(
                  "transition-all",
                  star <= (file.rating !== undefined && file.rating > 0 ? file.rating : 5) 
                    ? "text-amber-400 fill-amber-400 drop-shadow-[0_0_2px_rgba(251,191,36,0.6)]" 
                    : "text-muted-foreground/25 hover:text-amber-300"
                )} 
              />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {file.status === 'saved' ? (
            <span 
              className="px-1.5 py-0.5 bg-emerald-950/80 text-emerald-400 border border-emerald-500/60 rounded text-[8px] font-black uppercase tracking-wider flex items-center gap-0.5 shadow-xs" 
              title="সরাসরি আসল ফাইলে ৫-স্টার মেটাডাটা সেভ হয়েছে"
            >
              <CheckCircle2 size={9} />
              <span>SAVED</span>
            </span>
          ) : (
            <button 
              onClick={(e) => { e.stopPropagation(); downloadWithMetadata(file.id); }}
              className="px-1.5 py-0.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[8px] font-black uppercase tracking-wider flex items-center gap-0.5 shadow-xs transition-all active:scale-95 cursor-pointer"
              title="কোনো ডাউনলোড ছাড়াই সরাসরি এই ফাইলে ৫-স্টার মেটাডাটা সেভ করুন"
            >
              <Save size={9} />
              <span>SAVE</span>
            </button>
          )}
          <button 
            onClick={handleDelete}
            className="p-0.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded transition-all opacity-0 group-hover:opacity-100 cursor-pointer"
            title="Delete file"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>
    </div>
  );
});

// Helper to get initial storage
const getSavedConfig = () => {
  try {
    let parsed: any = null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      parsed = JSON.parse(raw);
    }
    const userSettingsRaw = localStorage.getItem('ai-metadata-pro-user-settings');
    if (userSettingsRaw) {
      const userSettings = JSON.parse(userSettingsRaw);
      if (parsed) {
        parsed.settings = { ...parsed.settings, ...userSettings };
      } else {
        parsed = { settings: userSettings };
      }
    }
    return parsed;
  } catch (e) {
    console.error("Error parsing saved config:", e);
  }
  return null;
};

const initialSaved = getSavedConfig();

export default function App() {
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => {
    return {
      gemini: ['', '', '', '', ''],
      groq: ['', '', '', '', ''],
      mistral: ['', '', '', '', ''],
      zai: ['', '', '', '', ''],
      ...(initialSaved?.apiConfig || {})
    };
  });

  const [activeKey, setActiveKey] = useState<{provider: keyof ApiConfig, index: number}>(() => {
    return initialSaved?.activeKey || {
      provider: 'gemini',
      index: 0
    };
  });

  const [settings, setSettings] = useState<GeneratorSettings>(() => {
    const defaultSettings: GeneratorSettings = {
      titleLength: [30, 70],
      descriptionLength: [100, 200],
      keywordsCount: 30,
      autoDownload: false,
      promptMode: 'default',
      marketplace: 'universal',
      aiModel: 'gemini-2.5-flash',
      titlePrefix: '',
      titleSuffix: '',
      keywordsPrefix: '',
      keywordsSuffix: '',
      customPrompt: '',
      optimizeKeywords: true,
      minTitleWords: 7,
      maxTitleWords: 15,
      minDescriptionWords: 20,
      maxDescriptionWords: 45,
      minKeywords: 20,
      maxKeywords: 50,
      titleChoice: 1,
      metadataFor: 'all',
      keywordStyle: 'mixed',
      singleWordKeywords: false,
      silhouette: false,
      transparentBackground: false,
      prohibitedWords: false,
      customPromptEnabled: false,
      autoGenerateOnAdd: false,
      savedKeywords: [],
      concurrency: 2,
      autoSyncFilenameWithTitle: true,
      filenameFormat: 'exact_title',
      freepikCompanionJpg: true,
      freepikCompanionJpgSize: 4000
    };
    const loaded = initialSaved?.settings ? { ...defaultSettings, ...initialSaved.settings } : defaultSettings;
    if (!loaded.keywordStyle) {
      loaded.keywordStyle = loaded.singleWordKeywords ? 'single' : 'mixed';
    }
    const validGeminiModels = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite-preview'];
    if (!loaded.aiModel || !validGeminiModels.includes(loaded.aiModel)) {
      loaded.aiModel = 'gemini-2.5-flash';
    }
    if (loaded.freepikCompanionJpg === undefined) {
      loaded.freepikCompanionJpg = true;
    }
    if (!loaded.freepikCompanionJpgSize) {
      loaded.freepikCompanionJpgSize = 4000;
    }
    return loaded;
  });
  const settingsRef = useRef<GeneratorSettings>(settings);
  settingsRef.current = settings;

  const [files, setFiles] = useState<StockMetadata[]>([]);
  const [fileObjects, setFileObjects] = useState<Record<string, File>>({});
  const [history, setHistory] = useState<HistoryItem[]>([]);
  
  // Bulk Undo / Redo Snapshots for Reverting Accidental Metadata Changes
  const [undoSnapshots, setUndoSnapshots] = useState<BulkUndoSnapshot[]>([]);
  const [redoSnapshots, setRedoSnapshots] = useState<BulkUndoSnapshot[]>([]);
  const lastSnapshotTimeRef = useRef<number>(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const isGeneratingRef = useRef(false);
  useEffect(() => {
    isGeneratingRef.current = isGenerating;
  }, [isGenerating]);
  const [isPaused, setIsPaused] = useState(false);
  const [cooldownTimer, setCooldownTimer] = useState(0);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const stopRef = React.useRef(false);
  const isPausedRef = React.useRef(false);
  const generationAbortControllerRef = useRef<AbortController | null>(null);
  const pendingQueueRef = useRef<StockMetadata[]>([]);
  const thumbnailAbortRef = useRef<boolean>(false);

  const handleStopGeneration = useCallback(() => {
    stopRef.current = true;
    if (generationAbortControllerRef.current) {
      try {
        generationAbortControllerRef.current.abort();
      } catch {}
      generationAbortControllerRef.current = null;
    }
    pendingQueueRef.current = [];
    setIsGenerating(false);
    setIsPaused(false);
    setFiles(prev => prev.map(f => (f.status === 'generating' || f.status === 'retrying') ? { ...f, status: 'pending' } : f));
    filesRef.current = filesRef.current.map(f => (f.status === 'generating' || f.status === 'retrying') ? { ...f, status: 'pending' } : f);
    showNotification("Metadata generation stopped immediately.", "info");
  }, []);
  
  useEffect(() => {
    isPausedRef.current = isPaused;
    if (isPaused) {
      setCooldownTimer(30);
      const interval = setInterval(() => {
        setCooldownTimer(prev => {
          if (prev <= 1) {
            clearInterval(interval);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [isPaused]);
  const [isDragging, setIsDragging] = useState(false);
  const [mode, setMode] = useState<'all' | 'image' | 'vector' | 'video' | 'prompt'>(() => {
    try {
      const saved = localStorage.getItem('ss_meta_active_mode_v1');
      if (saved && ['all', 'image', 'vector', 'video', 'prompt'].includes(saved)) {
        return saved as any;
      }
    } catch {}
    return 'all';
  });

  useEffect(() => {
    try {
      localStorage.setItem('ss_meta_active_mode_v1', mode);
    } catch {}
  }, [mode]);

  const [theme, setTheme] = useState<'teal' | 'dark' | 'system' | 'blue'>(() => {
    const saved = localStorage.getItem('app-theme');
    if (saved === 'light' || saved === 'classic') return 'teal';
    return (saved as any) || 'teal';
  });

  useEffect(() => {
    try {
      localStorage.setItem('app-theme', theme);
      const root = document.documentElement;
      root.classList.remove('dark', 'light', 'classic', 'blue', 'teal');
      if (theme === 'system' || theme === 'blue') {
        root.classList.add('blue');
      } else if (theme === 'teal') {
        root.classList.add('teal');
      } else {
        root.classList.add('dark');
      }
    } catch {}
  }, [theme]);

  const filesRef = useRef(files);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  const fileObjectsRef = useRef(fileObjects);
  useEffect(() => {
    fileObjectsRef.current = fileObjects;
  }, [fileObjects]);

  const isInIframeSafe = (): boolean => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  };

  const [fsApiBlocked, setFsApiBlocked] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = folderInputRef.current;
    if (el) {
      try {
        (el as any).webkitdirectory = true;
        el.setAttribute('webkitdirectory', '');
        el.setAttribute('directory', '');
      } catch {}
    }
  }, []);

  const fileHandlesRef = useRef<Record<string, any>>({});
  const latestEmbeddedBlobsRef = useRef<{ id: string; filename: string; blob: Blob }[]>([]);
  const [genOptions, setGenOptions] = useState(() => {
    const defaultGenOptions = {
      description: true,
      filenameHint: true,
      autoEmbed: true,
      autoRetry: true,
      pngIsolated: true,
      refinePngBg: false,
      autoSave: false,
      autoExport: false,
      aiEnhance: false
    };
    try {
      const savedV2 = localStorage.getItem('ss_meta_gen_options_v2');
      if (savedV2) {
        return { ...defaultGenOptions, ...JSON.parse(savedV2) };
      }
      const savedLegacy = localStorage.getItem('ss_meta_gen_options_v1');
      if (savedLegacy) {
        const parsed = JSON.parse(savedLegacy);
        return { ...defaultGenOptions, ...parsed, autoEmbed: true };
      }
    } catch {}
    return defaultGenOptions;
  });

  const genOptionsRef = useRef(genOptions);
  useEffect(() => {
    genOptionsRef.current = genOptions;
    try {
      localStorage.setItem('ss_meta_gen_options_v2', JSON.stringify(genOptions));
    } catch {}
  }, [genOptions]);

  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.removeItem('meta-master-files');
    } catch {}
  }, []);

  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isContactOpen, setIsContactOpen] = useState(false);
  const [isAppLoading, setIsAppLoading] = useState(true);
  const [newKeyword, setNewKeyword] = useState('');
  const [notification, setNotification] = useState<{ message: string; type: 'info' | 'error' | 'success' } | null>(null);

  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => setNotification(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [notification]);

  const formatFilename = useCallback((text: string, originalName?: string, fallbackExt: string = 'jpg') => {
    return sanitizeStockFilename(text, originalName, fallbackExt, settings.filenameFormat || 'exact_title');
  }, [settings.filenameFormat]);

  const updateFile = useCallback((id: string, updates: Partial<StockMetadata>) => {
    let computedNewFilename: string | undefined;

    setFiles(prev => {
      const exists = prev.find(f => f.id === id);
      if (!exists) return prev;
      
      return prev.map(f => {
        if (f.id === id) {
          const newMetadata = { ...f, ...updates };
          // Ensure originalFilename is never lost
          if (!newMetadata.originalFilename) {
            newMetadata.originalFilename = f.originalFilename || f.filename;
          }
          // Automatic filename synchronization whenever title changes
          if (updates.title !== undefined && updates.filename === undefined) {
            if (settings.autoSyncFilenameWithTitle !== false && updates.title.trim()) {
              const newName = sanitizeStockFilename(
                updates.title, 
                f.originalFilename || f.filename, 
                f.fileType || 'jpg',
                settings.filenameFormat || 'exact_title'
              );
              if (newName) {
                newMetadata.filename = newName;
                computedNewFilename = newName;
              }
            } else if (!updates.title?.trim() && (f.originalFilename || f.filename)) {
              newMetadata.filename = f.originalFilename || f.filename;
              computedNewFilename = newMetadata.filename;
            }
          } else if (updates.filename !== undefined) {
            computedNewFilename = updates.filename;
          }
          if (updates.keywords !== undefined || updates.title !== undefined) {
            const kwCount = (newMetadata.keywords || '').split(',').map(k => k.trim()).filter(Boolean).length;
            if (kwCount >= 35 && newMetadata.title?.trim()) {
              newMetadata.keywordScore = 100;
            } else if (kwCount >= 25) {
              newMetadata.keywordScore = 90;
            } else if (kwCount >= 15) {
              newMetadata.keywordScore = 75;
            } else if (kwCount > 0) {
              newMetadata.keywordScore = Math.min(100, Math.round((kwCount / 35) * 100));
            }
          }
          const refIdx = filesRef.current.findIndex(item => item.id === id);
          if (refIdx !== -1) {
            filesRef.current[refIdx] = newMetadata;
          }
          return newMetadata;
        }
        return f;
      });
    });

    if (computedNewFilename) {
      const targetName = computedNewFilename;
      setFileObjects(prev => {
        const file = prev[id];
        if (!file || file.name === targetName) return prev;
        try {
          const renamed = new File([file], targetName, { type: file.type, lastModified: file.lastModified });
          if ((file as any).handle) (renamed as any).handle = (file as any).handle;
          if ((file as any).parentDirHandle) (renamed as any).parentDirHandle = (file as any).parentDirHandle;
          fileObjectsRef.current[id] = renamed;
          return { ...prev, [id]: renamed };
        } catch {
          return prev;
        }
      });
    }
  }, [settings.autoSyncFilenameWithTitle, settings.filenameFormat]);

  const deleteFile = useCallback((id: string) => {
    setFiles(prev => prev.filter(f => f.id !== id));
    setFileObjects(prev => {
      const newObjs = { ...prev };
      delete newObjs[id];
      return newObjs;
    });
  }, []);

  const showNotification = (_message: string, _type: 'info' | 'error' | 'success' = 'info') => {
    // Notification popups permanently disabled per user requirement:
    // "AMI BOLCI LAM EI DHORONEER NOTIFIKATIION POPUP ASBE NA KOHONOI EI DHORONER KONO POPUP ASBE NA"
  };

  // Push a snapshot to the Undo stack before performing bulk metadata modifications
  const pushUndoSnapshot = useCallback((actionName: string, customFiles?: StockMetadata[], _customFileObjects?: Record<string, File>) => {
    const now = Date.now();
    // Debounce duplicate snapshots within 800ms
    if (now - lastSnapshotTimeRef.current < 800) {
      return;
    }
    lastSnapshotTimeRef.current = now;

    const currentFiles = customFiles || filesRef.current;
    if (!currentFiles || currentFiles.length === 0) return;

    // High performance shallow clone: Avoid heavy JSON.stringify on thousands of items
    const snapshotFiles: StockMetadata[] = currentFiles.map(f => ({
      id: f.id,
      filename: f.filename,
      originalFilename: f.originalFilename,
      currentDiskFilename: f.currentDiskFilename,
      title: f.title,
      description: f.description,
      keywords: f.keywords,
      category: f.category,
      rating: f.rating,
      status: f.status,
      fileType: f.fileType,
      previewUrl: f.previewUrl
    }));

    const newSnapshot: BulkUndoSnapshot = {
      id: Math.random().toString(36).substring(2, 9),
      actionName,
      timestamp: now,
      files: snapshotFiles
    };

    setUndoSnapshots(prev => [...prev.slice(-4), newSnapshot]); // Keep up to 5 states to prevent memory bloat
    setRedoSnapshots([]); // Clear redo stack on fresh action
  }, []);

  // Undo the last bulk metadata generation or modification operation
  const handleUndoBulk = useCallback(() => {
    if (undoSnapshots.length === 0) {
      showNotification("No bulk actions to undo.", "info");
      return;
    }

    const snapshotToRestore = undoSnapshots[undoSnapshots.length - 1];
    const remainingSnapshots = undoSnapshots.slice(0, -1);

    // Save current state into Redo stack before restoring
    const currentFilesClone: StockMetadata[] = filesRef.current.map(f => ({ ...f }));
    const redoSnapshot: BulkUndoSnapshot = {
      id: Math.random().toString(36).substring(2, 9),
      actionName: snapshotToRestore.actionName,
      timestamp: Date.now(),
      files: currentFilesClone
    };
    setRedoSnapshots(prev => [...prev.slice(-4), redoSnapshot]);

    // Restore files
    setFiles(snapshotToRestore.files);
    setUndoSnapshots(remainingSnapshots);

    showNotification(
      `✓ Reverted "${snapshotToRestore.actionName}"! Restored ${snapshotToRestore.files.length} file(s) to previous state.`,
      "success"
    );
  }, [undoSnapshots]);

  // Redo the last undone bulk action
  const handleRedoBulk = useCallback(() => {
    if (redoSnapshots.length === 0) return;

    const snapshotToRestore = redoSnapshots[redoSnapshots.length - 1];
    const remainingRedo = redoSnapshots.slice(0, -1);

    // Push current state into undo stack
    const currentFilesClone: StockMetadata[] = filesRef.current.map(f => ({ ...f }));
    const undoSnapshot: BulkUndoSnapshot = {
      id: Math.random().toString(36).substring(2, 9),
      actionName: snapshotToRestore.actionName,
      timestamp: Date.now(),
      files: currentFilesClone
    };
    setUndoSnapshots(prev => [...prev.slice(-4), undoSnapshot]);

    // Apply redone state
    setFiles(snapshotToRestore.files);
    setRedoSnapshots(remainingRedo);

    showNotification(
      `✓ Redone "${snapshotToRestore.actionName}"! Restored ${snapshotToRestore.files.length} file(s).`,
      "success"
    );
  }, [redoSnapshots]);

  // Keyboard shortcut listener for Ctrl+Z (Undo) and Ctrl+Y / Ctrl+Shift+Z (Redo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept native text field undo/redo while actively editing inputs
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedoBulk();
        } else {
          handleUndoBulk();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedoBulk();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndoBulk, handleRedoBulk]);

  // Universal Tactile & Click Feedback for ALL Buttons across the App
  // ("sob buttoney jeno click korley jeno money hoi buttoney click hoicey")
  useEffect(() => {
    const handleGlobalButtonClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement)?.closest('button');
      if (!target || target.disabled) return;

      // 1. Tactile Haptic Vibration on Touch/Mobile Devices (10ms)
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(10); } catch {}
      }

      // 2. Crisp subtle mechanical micro-click sound via Web Audio API (non-blocking & auto-closed)
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(650, ctx.currentTime);
          osc.frequency.exponentialRampToValueAtTime(320, ctx.currentTime + 0.018);
          gain.gain.setValueAtTime(0.035, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.018);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.02);
          setTimeout(() => {
            try { ctx.close(); } catch {}
          }, 50);
        }
      } catch {}
    };

    window.addEventListener('click', handleGlobalButtonClick, false);
    return () => window.removeEventListener('click', handleGlobalButtonClick, false);
  }, []);

  const handleApplyAffixesToAllFiles = useCallback(() => {
    if (!settings.titlePrefix?.trim() && !settings.titleSuffix?.trim() && !settings.keywordsPrefix?.trim() && !settings.keywordsSuffix?.trim()) {
      showNotification("Please enter a Title Prefix/Suffix or Keywords Prefix/Suffix first.", "error");
      return;
    }
    pushUndoSnapshot("Bulk Title/Keywords Affixes", filesRef.current);
    const renamedMap: Record<string, string> = {};
    setFiles(prev => prev.map(f => {
      const affixed = applyTitleAndKeywordsAffixes(f.title, f.keywords, settings);
      const kwCount = (affixed.keywords || '').split(',').map(k => k.trim()).filter(Boolean).length;
      let newFilename = f.filename;
      if (settings.autoSyncFilenameWithTitle !== false && affixed.title?.trim()) {
        newFilename = sanitizeStockFilename(affixed.title, f.originalFilename || f.filename, f.fileType || 'jpg', settings.filenameFormat || 'exact_title');
        if (newFilename !== f.filename) {
          renamedMap[f.id] = newFilename;
        }
      }
      return {
        ...f,
        title: affixed.title,
        filename: newFilename,
        keywords: affixed.keywords,
        keywordScore: kwCount >= 35 ? 100 : kwCount >= 25 ? 90 : Math.min(100, kwCount * 3)
      };
    }));

    if (Object.keys(renamedMap).length > 0) {
      setFileObjects(prev => {
        const next = { ...prev };
        for (const [id, newName] of Object.entries(renamedMap)) {
          if (next[id] && next[id].name !== newName) {
            try {
              next[id] = new File([next[id]], newName, { type: next[id].type, lastModified: next[id].lastModified });
            } catch {}
          }
        }
        return next;
      });
    }

    showNotification("Applied Title & Keywords Prefix/Suffix to all current files!", "success");
  }, [settings, pushUndoSnapshot]);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isExtensionsOpen, setIsExtensionsOpen] = useState(false);
  const [isManageKeysOpen, setIsManageKeysOpen] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState(false);
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatusResult>(checkCurrentLicenseStatus);

  const refreshLicenseStatus = useCallback(() => {
    setLicenseStatus(checkCurrentLicenseStatus());
  }, []);

  // Sync existing local keys to server on mount and continuously monitor license validity
  useEffect(() => {
    syncLocalKeysToServer();

    // Start real-time server-synced heartbeat
    const stopHeartbeat = startLicenseHeartbeat((terminationReason) => {
      refreshLicenseStatus();
      showNotification(terminationReason, 'error');
    });

    return () => {
      stopHeartbeat();
    };
  }, [refreshLicenseStatus, showNotification]);

  const [extensionInitialTab, setExtensionInitialTab] = useState<'hub' | 'image-to-prompt' | 'prompt-expander' | 'palette-scout' | 'upscaler-advisor'>('hub');
  const [expandedSettingsSections, setExpandedSettingsSections] = useState<Record<string, boolean>>({
    marketplace: false,
    aiModel: false,
    imagerOptions: false,
    affixes: false,
    autoSync: false,
    savedKeywords: false,
    customPrompt: false,
  });

  const toggleSettingsSection = useCallback((section: string) => {
    setExpandedSettingsSections(prev => ({ ...prev, [section]: !prev[section] }));
  }, []);

  const expandAllSettings = useCallback(() => {
    setExpandedSettingsSections({
      marketplace: true,
      aiModel: true,
      imagerOptions: true,
      affixes: true,
      autoSync: true,
      savedKeywords: true,
      customPrompt: true,
    });
  }, []);

  const collapseAllSettings = useCallback(() => {
    setExpandedSettingsSections({
      marketplace: false,
      aiModel: false,
      imagerOptions: false,
      affixes: false,
      autoSync: false,
      savedKeywords: false,
      customPrompt: false,
    });
  }, []);
  const [errorModal, setErrorModal] = useState<{ isOpen: boolean; message: string; filename: string }>({ isOpen: false, message: '', filename: '' });

  const openErrorModal = useCallback((message: string, filename: string) => {
    setErrorModal({ isOpen: true, message, filename });
  }, []);

  const [previewModalFileId, setPreviewModalFileId] = useState<string | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const previewModalFile = useMemo(() => {
    if (!previewModalFileId) return null;
    return files.find(f => f.id === previewModalFileId) || null;
  }, [previewModalFileId, files]);
  const openPreviewModal = useCallback((file: StockMetadata) => {
    setPreviewModalFileId(file.id);
    setPreviewZoom(1);
    setVideoCurrentTime(0);
    setVideoDuration(0);
  }, []);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [videoCurrentTime, setVideoCurrentTime] = useState<number>(0);
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [previewModalVideoUrl, setPreviewModalVideoUrl] = useState<string | undefined>(undefined);

  // Maintain a stable ObjectURL for the active video in the Preview Modal so onTimeUpdate re-renders NEVER reset playback!
  useEffect(() => {
    if (!previewModalFileId) {
      setPreviewModalVideoUrl(undefined);
      return;
    }
    const target = filesRef.current.find(f => f.id === previewModalFileId);
    if (!target) {
      setPreviewModalVideoUrl(undefined);
      return;
    }
    const ext = (target.fileType || target.filename.split('.').pop() || '').toLowerCase();
    const isVid = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext);
    if (!isVid) {
      setPreviewModalVideoUrl(undefined);
      return;
    }

    let createdObjUrl: string | undefined;
    let cancelled = false;

    const resolveVideoUrl = async () => {
      let fObj = fileObjectsRef.current[previewModalFileId] || fileObjects[previewModalFileId];
      if (!fObj && (target.handle || fileHandlesRef.current[previewModalFileId])) {
        try {
          const h = target.handle || fileHandlesRef.current[previewModalFileId];
          if (typeof h?.getFile === 'function') {
            fObj = await h.getFile();
            if (fObj) fileObjectsRef.current[previewModalFileId] = fObj;
          }
        } catch {}
      }
      if (cancelled) return;
      if (fObj && fObj.size > 0) {
        const mime = fObj.type || (ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4');
        const typedBlob = fObj.type ? fObj : new Blob([fObj], { type: mime });
        createdObjUrl = URL.createObjectURL(typedBlob);
        setPreviewModalVideoUrl(createdObjUrl);
      } else if (target.previewUrl && !target.previewUrl.startsWith('data:image/')) {
        setPreviewModalVideoUrl(target.previewUrl);
      } else {
        setPreviewModalVideoUrl(undefined);
      }
    };

    resolveVideoUrl();

    return () => {
      cancelled = true;
      if (createdObjUrl) {
        try {
          URL.revokeObjectURL(createdObjUrl);
        } catch {}
      }
    };
  }, [previewModalFileId]);
  const [isInspectorOpen, setIsInspectorOpen] = useState(true);
  const [selectedExportSite, setSelectedExportSite] = useState(() => {
    try {
      return localStorage.getItem('ss_meta_selected_export_site_v1') || 'adobe';
    } catch {
      return 'adobe';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('ss_meta_selected_export_site_v1', selectedExportSite);
    } catch {}
  }, [selectedExportSite]);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [directoryHandle, setDirectoryHandle] = useState<any>(null);
  const directoryHandleRef = useRef<any>(null);
  const grantedDirHandlesRef = useRef<any[]>([]);
  const activeBlobUrlsRef = useRef<Record<string, string[]>>({});
  const [folderName, setFolderName] = useState<string>('');

  const registerBlobUrl = (key: string, url?: string) => {
    if (!url || !url.startsWith('blob:')) return;
    const k = key || '__global__';
    if (!activeBlobUrlsRef.current[k]) {
      activeBlobUrlsRef.current[k] = [];
    }
    if (!activeBlobUrlsRef.current[k].includes(url)) {
      activeBlobUrlsRef.current[k].push(url);
    }
  };

  const revokeAllBlobUrlsForFile = (key?: string) => {
    if (key && activeBlobUrlsRef.current[key]) {
      for (const u of activeBlobUrlsRef.current[key]) {
        try { URL.revokeObjectURL(u); } catch {}
      }
      delete activeBlobUrlsRef.current[key];
    }
    if (!key) {
      for (const k of Object.keys(activeBlobUrlsRef.current)) {
        for (const u of activeBlobUrlsRef.current[k]) {
          try { URL.revokeObjectURL(u); } catch {}
        }
      }
      activeBlobUrlsRef.current = {};
    }
  };

  // Detach disk-backed File (BlobDataItem::Type::kFile) into pure RAM ArrayBuffer (BlobDataItem::Type::kBytes)
  // while preserving 100% original resolution and byte-for-byte fidelity, so Windows NTFS NEVER holds a read lock on the file!
  const detachFileToRam = async (diskFile: File, handle?: any, parentDir?: any): Promise<File> => {
    if (!diskFile) return diskFile;
    if ((diskFile as any).__detachedInRam) {
      if (handle) (diskFile as any).handle = handle;
      if (parentDir) (diskFile as any).parentDirHandle = parentDir;
      return diskFile;
    }
    try {
      // Detach files up to 250MB into pure RAM bytes immediately so Chromium closes the OS file handle right away
      if (diskFile.size <= 250 * 1024 * 1024) {
        const ab = await diskFile.arrayBuffer();
        const ramFile = new File([ab], diskFile.name, {
          type: diskFile.type || '',
          lastModified: diskFile.lastModified || Date.now()
        });
        if (handle || (diskFile as any).handle) {
          (ramFile as any).handle = handle || (diskFile as any).handle;
        }
        if (parentDir || (diskFile as any).parentDirHandle) {
          (ramFile as any).parentDirHandle = parentDir || (diskFile as any).parentDirHandle;
        }
        (ramFile as any).__detachedInRam = true;
        return ramFile;
      }
    } catch {}
    if (handle) (diskFile as any).handle = handle;
    if (parentDir) (diskFile as any).parentDirHandle = parentDir;
    return diskFile;
  };

  // Persist FileSystemDirectoryHandle(s) in IndexedDB so all previously granted folders are remembered across reloads / NEW TAB without re-asking!
  const saveDirHandleToIdb = async (handle: any) => {
    if (!handle || typeof indexedDB === 'undefined') return;
    try {
      const existingList = grantedDirHandlesRef.current.filter(Boolean);
      let alreadyInMem = false;
      for (const h of existingList) {
        try {
          if (h === handle || (typeof h.isSameEntry === 'function' && await h.isSameEntry(handle))) {
            alreadyInMem = true;
            break;
          }
        } catch {}
      }
      if (!alreadyInMem) {
        grantedDirHandlesRef.current = [handle, ...existingList].slice(0, 20);
      }

      const req = indexedDB.open('ss_smart_meta_handles_db', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('handles')) {
          db.createObjectStore('handles');
        }
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction('handles', 'readwrite');
          const store = tx.objectStore('handles');
          store.put(handle, 'lastDirHandle');
          store.put(grantedDirHandlesRef.current, 'dirHandlesList');
        } catch {}
      };
    } catch {}
  };

  const loadDirHandleFromIdb = async (): Promise<any> => {
    if (typeof indexedDB === 'undefined') return null;
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open('ss_smart_meta_handles_db', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('handles')) {
            db.createObjectStore('handles');
          }
        };
        req.onsuccess = () => {
          try {
            const db = req.result;
            if (!db.objectStoreNames.contains('handles')) {
              resolve(null);
              return;
            }
            const tx = db.transaction('handles', 'readonly');
            const store = tx.objectStore('handles');
            const listReq = store.get('dirHandlesList');
            const getReq = store.get('lastDirHandle');
            let listDone = false;
            let lastDone = false;
            let lastVal: any = null;
            const finish = () => {
              if (!listDone || !lastDone) return;
              if (lastVal && !grantedDirHandlesRef.current.includes(lastVal)) {
                grantedDirHandlesRef.current = [lastVal, ...grantedDirHandlesRef.current].filter(Boolean);
              }
              resolve(lastVal || grantedDirHandlesRef.current[0] || null);
            };
            listReq.onsuccess = () => {
              if (Array.isArray(listReq.result) && listReq.result.length > 0) {
                const merged = [...listReq.result.filter(Boolean)];
                for (const existing of grantedDirHandlesRef.current) {
                  if (existing && !merged.includes(existing)) merged.push(existing);
                }
                grantedDirHandlesRef.current = merged;
              }
              listDone = true;
              finish();
            };
            listReq.onerror = () => {
              listDone = true;
              finish();
            };
            getReq.onsuccess = () => {
              lastVal = getReq.result || null;
              lastDone = true;
              finish();
            };
            getReq.onerror = () => {
              lastDone = true;
              finish();
            };
          } catch {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  };

  useEffect(() => {
    if (isInIframeSafe()) return;
    loadDirHandleFromIdb().then(async (savedDir) => {
      if (!savedDir || directoryHandleRef.current) return;
      try {
        if (typeof savedDir.queryPermission === 'function') {
          const qp = await savedDir.queryPermission({ mode: 'readwrite' });
          if (qp === 'granted') {
            directoryHandleRef.current = savedDir;
            (window as any).__ss_active_dir = savedDir;
            setDirectoryHandle(savedDir);
            setFolderName((prev) => prev || savedDir.name || '');
          }
        }
      } catch {}
    }).catch(() => {});
  }, []);

  const [apiStatus, setApiStatus] = useState<ApiStatus>({});
  const [isEmbedModalOpen, setIsEmbedModalOpen] = useState(false);
  const [embedPopup, setEmbedPopup] = useState<{
    isOpen: boolean;
    type: 'image' | 'video' | 'eps' | 'all' | 'single';
    total: number;
    current: number;
    currentFilename: string;
    status: 'processing' | 'completed' | 'error';
    inPlaceCount: number;
    renamedDiskCount?: number;
    message?: string;
  }>({
    isOpen: false,
    type: 'all',
    total: 0,
    current: 0,
    currentFilename: '',
    status: 'processing',
    inPlaceCount: 0,
    renamedDiskCount: 0,
    message: ''
  });

  // Auto-dismiss completed embed popup cleanly after 1.8 seconds
  useEffect(() => {
    if (embedPopup.isOpen && embedPopup.status === 'completed') {
      const timer = setTimeout(() => {
        setEmbedPopup(prev => ({ ...prev, isOpen: false }));
      }, 1800);
      return () => clearTimeout(timer);
    }
  }, [embedPopup.isOpen, embedPopup.status]);

  const verifyHandlePermission = async (handle: any): Promise<boolean> => {
    if (!handle) return false;
    try {
      if (typeof handle.queryPermission === 'function') {
        const q = await handle.queryPermission({ mode: 'readwrite' });
        if (q === 'granted') return true;
        if (typeof handle.requestPermission === 'function') {
          const req = await handle.requestPermission({ mode: 'readwrite' });
          return req === 'granted';
        }
      }
      return true;
    } catch (err) {
      console.warn("Handle permission check:", err);
      return true;
    }
  };

  const ensureDirectoryHandle = async (): Promise<any> => {
    return directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);
  };
  useEffect(() => {
    const loadData = async () => {
      try {
        const savedConfig = localStorage.getItem(STORAGE_KEY);
        if (savedConfig) {
          const { apiConfig: savedApi, settings: savedSettings, activeKey: savedActiveKey } = JSON.parse(savedConfig);
          
          if (savedApi) {
            setApiConfig(prev => ({
              gemini: ['', '', '', '', ''],
              groq: ['', '', '', '', ''],
              mistral: ['', '', '', '', ''],
              zai: ['', '', '', '', ''],
              ...prev,
              ...savedApi
            }));
          }
          
          if (savedSettings) {
            setSettings(prev => ({
              ...prev,
              ...savedSettings
            }));
          }
          
          if (savedActiveKey) {
            setActiveKey(savedActiveKey);
          }
        }

        const validGeminiModels = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite-preview'];
        const userSettingsRaw = localStorage.getItem('ai-metadata-pro-user-settings');
        if (userSettingsRaw) {
          const userSettings = JSON.parse(userSettingsRaw);
          if (userSettings.aiModel && !validGeminiModels.includes(userSettings.aiModel)) {
            userSettings.aiModel = 'gemini-2.5-flash';
          }
          setSettings(prev => ({
            ...prev,
            ...userSettings
          }));
        }

        // Also load from server permanent storage (/api/user-settings) so settings and API keys are shared across Preview and New Tab
        try {
          const srvRes = await fetch('/api/user-settings');
          if (srvRes.ok) {
            const srvData = await srvRes.json();
            if (srvData && srvData.success) {
              if (srvData.settings) {
                const normalizedSrvSettings = { ...srvData.settings };
                if (normalizedSrvSettings.aiModel && !validGeminiModels.includes(normalizedSrvSettings.aiModel)) {
                  normalizedSrvSettings.aiModel = 'gemini-2.5-flash';
                }
                setSettings(prev => ({
                  ...prev,
                  ...normalizedSrvSettings
                }));
              }
              if (srvData.apiConfig && typeof srvData.apiConfig === 'object') {
                setApiConfig(prev => {
                  const hasLocalKeys = Object.values(prev || {}).some((arr: any) => Array.isArray(arr) && arr.some((k: string) => k && k.trim()));
                  if (!hasLocalKeys) {
                    return {
                      gemini: ['', '', '', '', ''],
                      groq: ['', '', '', '', ''],
                      mistral: ['', '', '', '', ''],
                      zai: ['', '', '', '', ''],
                      ...prev,
                      ...srvData.apiConfig
                    };
                  }
                  return prev;
                });
              }
            }
          }
        } catch {}

        // Restore active workspace session from server ONLY when explicitly synced via NEW TAB (?sync=1)
        // so fresh visits on a published URL never load stale ghost rows without disk handles.
        try {
          const shouldSyncSession = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('sync') === '1';
          if (shouldSyncSession) {
            const wsRes = await fetch('/api/workspace-session');
            if (wsRes.ok) {
              const wsData = await wsRes.json();
              if (wsData?.success && wsData?.session && Array.isArray(wsData.session.files) && wsData.session.files.length > 0 && filesRef.current.length === 0) {
                const restoredFiles: StockMetadata[] = wsData.session.files;
                filesRef.current = restoredFiles;
                setFiles(restoredFiles);
                if (wsData.session.folderName) {
                  setFolderName(wsData.session.folderName);
                }
                if (wsData.session.mode && ['all', 'image', 'vector', 'video'].includes(wsData.session.mode)) {
                  setMode(wsData.session.mode as any);
                }
                setSelectedFileId(restoredFiles[0]?.id || null);
              }
            }
          }
        } catch {}

        const savedHistory = localStorage.getItem(HISTORY_KEY);
        if (savedHistory) {
          setHistory(JSON.parse(savedHistory));
        }
      } catch (err) {
        console.error("Failed to load settings:", err);
      } finally {
        // Ensure the loader stays for at least 800ms for visual consistency
        setTimeout(() => setIsAppLoading(false), 800);
      }
    };

    loadData();
  }, []);

  // Sync active workspace files & metadata to server session so opening NEW TAB immediately has all uploaded files & generated metadata
  useEffect(() => {
    if (isAppLoading) return;
    const syncTimer = setTimeout(() => {
      fetch('/api/workspace-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files,
          folderName,
          mode
        })
      }).catch(() => {});
    }, 350);
    return () => clearTimeout(syncTimer);
  }, [files, folderName, mode, isAppLoading]);

  // Save config to local storage and permanent disk storage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ apiConfig, settings, activeKey }));
      localStorage.setItem('ai-metadata-pro-user-settings', JSON.stringify(settings));
    } catch (err) {
      console.error("Failed to save config to local storage:", err);
    }

    // Debounced disk save to /api/user-settings (never lost, shared across Preview and New Tab)
    const diskTimer = setTimeout(() => {
      fetch('/api/user-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings, apiConfig, activeKey })
      }).catch(() => {});
    }, 400);

    return () => clearTimeout(diskTimer);
  }, [apiConfig, settings, activeKey]);

  // Save history to local storage with optimization
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        // Strip non-serializable and heavy data from history
        const optimizedHistory = history.map(item => ({
          ...item,
          files: item.files.map(f => ({
            ...f,
            previewUrl: undefined,
            handle: undefined
          }))
        }));
        localStorage.setItem(HISTORY_KEY, JSON.stringify(optimizedHistory));
      } catch (err) {
        console.error("Failed to save history to local storage:", err);
        if (history.length > 5) {
          setHistory(prev => prev.slice(0, 5));
        }
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [history]);

  // Handle Theme Switching with #359FA0 primary teal
  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('dark', 'blue', 'light', 'classic', 'teal');
    root.style.colorScheme = 'dark';
    if (theme === 'system' || theme === 'blue') {
      root.classList.add('blue');
    } else if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.add('teal');
    }
    try {
      localStorage.setItem('app-theme', theme);
    } catch (e) {
      console.error(e);
    }
  }, [theme]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
  };

  const pendingEmbedTypeRef = useRef<'image' | 'video' | 'eps' | 'all' | null>(null);

  const createFastMemoryThumbnail = async (file: File): Promise<string | undefined> => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(file, {
          resizeWidth: 160,
          resizeHeight: 160,
          resizeQuality: 'low'
        } as any);
        const w = Math.max(1, bmp.width);
        const h = Math.max(1, bmp.height);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bmp, 0, 0, w, h);
          bmp.close();
          const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
          if (dataUrl && dataUrl.length > 100) return dataUrl;
        } else {
          bmp.close();
        }
      } catch {}
    }
    return undefined;
  };

  // Throttled thumbnail queue (max 2 concurrent) so loading 46+ huge 12384x6912 (85MP) images never spikes RAM or freezes the tab
  const thumbQueueRef = useRef<Array<{ file: File; resolve: (url: string | undefined) => void }>>([]);
  const activeThumbWorkersRef = useRef(0);

  const pumpThumbnailQueue = () => {
    while (activeThumbWorkersRef.current < 2 && thumbQueueRef.current.length > 0) {
      const task = thumbQueueRef.current.shift()!;
      activeThumbWorkersRef.current++;
      createFastMemoryThumbnail(task.file)
        .then(res => task.resolve(res))
        .catch(() => task.resolve(undefined))
        .finally(() => {
          setTimeout(() => {
            activeThumbWorkersRef.current = Math.max(0, activeThumbWorkersRef.current - 1);
            pumpThumbnailQueue();
          }, 25);
        });
    }
  };

  const enqueueMemoryThumbnail = (file: File): Promise<string | undefined> => {
    return new Promise(resolve => {
      thumbQueueRef.current.push({ file, resolve });
      pumpThumbnailQueue();
    });
  };

  // Throttled queue (max 2 concurrent) for EPS Ghostscript & Video FFmpeg thumbnail extraction so 50+ EPS uploads never flood /api/render-eps
  const assetThumbQueueRef = useRef<Array<{ run: () => Promise<string | undefined>; resolve: (url: string | undefined) => void }>>([]);
  const activeAssetThumbWorkersRef = useRef(0);

  const previewRenderInFlightRef = useRef<Set<string>>(new Set());

  const pumpAssetThumbnailQueue = () => {
    while (activeAssetThumbWorkersRef.current < 3 && assetThumbQueueRef.current.length > 0) {
      const task = assetThumbQueueRef.current.shift()!;
      activeAssetThumbWorkersRef.current++;
      task.run()
        .then(res => task.resolve(res))
        .catch(() => task.resolve(undefined))
        .finally(() => {
          setTimeout(() => {
            activeAssetThumbWorkersRef.current = Math.max(0, activeAssetThumbWorkersRef.current - 1);
            pumpAssetThumbnailQueue();
          }, 40);
        });
    }
  };

  const enqueueAssetThumbnail = (run: () => Promise<string | undefined>): Promise<string | undefined> => {
    return new Promise(resolve => {
      assetThumbQueueRef.current.push({ run, resolve });
      pumpAssetThumbnailQueue();
    });
  };

  const requestReadWriteOnHandles = async (dirHandle: any, items: StockMetadata[]) => {
    let dirGranted = false;
    const candidateDirs = Array.from(new Set([
      dirHandle,
      directoryHandleRef.current,
      directoryHandle,
      typeof window !== 'undefined' ? (window as any).__ss_active_dir : null,
      ...grantedDirHandlesRef.current
    ].filter(Boolean)));

    for (const d of candidateDirs) {
      if (d && typeof d.queryPermission === 'function') {
        try {
          const q = await d.queryPermission({ mode: 'readwrite' });
          if (q === 'granted') {
            dirGranted = true;
          } else if (typeof d.requestPermission === 'function') {
            const req = await d.requestPermission({ mode: 'readwrite' });
            if (req === 'granted') dirGranted = true;
          }
        } catch {}
      }
    }

    // Check if any item already has a parentDirHandle
    for (const item of items) {
      const pDir = (item as any).parentDirHandle || (fileObjectsRef.current[item.id] as any)?.parentDirHandle;
      if (pDir && typeof pDir.queryPermission === 'function') {
        try {
          const q = await pDir.queryPermission({ mode: 'readwrite' });
          if (q === 'granted') {
            dirGranted = true;
          } else if (typeof pDir.requestPermission === 'function') {
            const req = await pDir.requestPermission({ mode: 'readwrite' });
            if (req === 'granted') dirGranted = true;
          }
        } catch {}
      }
    }

    // For items selected via SELECT FILE or Drag-and-Drop that do not have a granted parentDirHandle on that item,
    // request readwrite permission on the file handle while user gesture is active.
    let anyFileGranted = false;
    for (const item of items) {
      const itemParentDir = (item as any).parentDirHandle || (fileObjectsRef.current[item.id] as any)?.parentDirHandle;
      if (dirGranted && itemParentDir) continue;
      const actualObj = fileObjectsRef.current[item.id] || fileObjects[item.id];
      const h = item.handle || fileHandlesRef.current[item.id] || (actualObj as any)?.handle;
      if (!h || typeof h.queryPermission !== 'function') continue;
      if (!isSupportedStockAssetFilename(h.name || item.filename || '')) continue;
      try {
        const q = await h.queryPermission({ mode: 'readwrite' });
        if (q === 'granted') {
          anyFileGranted = true;
          continue;
        }
        if (typeof h.requestPermission === 'function') {
          const req = await h.requestPermission({ mode: 'readwrite' });
          if (req === 'granted') {
            anyFileGranted = true;
          } else {
            break;
          }
        }
      } catch {
        break;
      }
    }
    return dirGranted || anyFileGranted;
  };

  // Match any standalone FileSystemFileHandle items against a list of verified directory handles
  const attachMatchingParentDirs = async (itemsToMatch: StockMetadata[], dirCandidates: any[]) => {
    const validDirs = Array.from(new Set(dirCandidates.filter(Boolean)));
    if (validDirs.length === 0) return;

    for (const item of itemsToMatch) {
      const actualObj = fileObjectsRef.current[item.id] || fileObjects[item.id];
      const existingPDir = (item as any).parentDirHandle || (actualObj as any)?.parentDirHandle;
      if (existingPDir) {
        try {
          if (typeof existingPDir.queryPermission !== 'function' || (await existingPDir.queryPermission({ mode: 'readwrite' })) === 'granted') {
            continue;
          }
        } catch {}
      }

      const h = item.handle || fileHandlesRef.current[item.id] || (actualObj as any)?.handle;
      const tryNames = Array.from(new Set([
        h?.name,
        (item as any).currentDiskFilename,
        (item as any).initialDiskFilename,
        item.originalFilename,
        item.filename
      ].filter(Boolean) as string[]));

      let matchedDir: any = null;
      let matchedFh: any = null;

      for (const kd of validDirs) {
        if (matchedDir) break;
        try {
          if (typeof kd.queryPermission === 'function') {
            const qp = await kd.queryPermission({ mode: 'readwrite' });
            if (qp !== 'granted') continue;
          }
        } catch {
          continue;
        }

        if (h && typeof kd.resolve === 'function') {
          try {
            const rel = await kd.resolve(h);
            if (Array.isArray(rel) && rel.length > 0) {
              let sub = kd;
              for (let i = 0; i < rel.length - 1; i++) {
                sub = await sub.getDirectoryHandle(rel[i]);
              }
              matchedDir = sub;
              try {
                matchedFh = await sub.getFileHandle(rel[rel.length - 1]);
              } catch {}
              break;
            }
          } catch {}
        }

        if (typeof kd.getFileHandle === 'function') {
          for (const nm of tryNames) {
            try {
              const fh = await kd.getFileHandle(nm);
              if (fh) {
                if (h && typeof fh.isSameEntry === 'function') {
                  if (await fh.isSameEntry(h)) {
                    matchedDir = kd;
                    matchedFh = fh;
                    break;
                  }
                } else if (!h) {
                  matchedDir = kd;
                  matchedFh = fh;
                  break;
                }
              }
            } catch {}
          }
        }
      }

      if (matchedDir) {
        (item as any).parentDirHandle = matchedDir;
        if (actualObj) (actualObj as any).parentDirHandle = matchedDir;
        if (matchedFh) {
          item.handle = matchedFh;
          fileHandlesRef.current[item.id] = matchedFh;
          if (actualObj) (actualObj as any).handle = matchedFh;
        }
      }
    }
  };

  // Ensures that files selected via SELECT FILE also have folder rename capability on standard Chrome/Edge
  // where FileSystemFileHandle.move() throws NotSupportedError on local disk files.
  // CRITICAL: When showDirectoryPicker is needed, it MUST be the VERY FIRST user-gesture-consuming await in the click handler
  // so Chrome's transient user activation (navigator.userActivation.isActive) is never consumed or expired!
  const ensureRenamePermissionOnClick = async (dirHandle: any, items: StockMetadata[], forceRenameWanted: boolean = false): Promise<any> => {
    const renameWanted = forceRenameWanted || (settingsRef.current.autoSyncFilenameWithTitle !== false);
    const inIframe = isInIframeSafe();
    const scanList = (items && items.length > 0) ? items : filesRef.current;

    const activeTopDir =
      dirHandle ||
      directoryHandleRef.current ||
      directoryHandle ||
      (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);

    // 1. Passively check ALREADY-GRANTED folders first (queryPermission & resolve/getFileHandle do NOT consume transient user activation!)
    if (renameWanted && !inIframe && typeof window !== 'undefined') {
      const passiveDirs = Array.from(new Set([
        activeTopDir,
        dirHandle,
        directoryHandleRef.current,
        directoryHandle,
        (window as any).__ss_active_dir,
        ...grantedDirHandlesRef.current
      ].filter(Boolean)));
      if (passiveDirs.length > 0) {
        await attachMatchingParentDirs(scanList, passiveDirs);
      }
    }

    // 2. Check if any item still has a standalone FileSystemFileHandle without a verified parentDirHandle
    let standaloneHandle: any = null;
    if (renameWanted && !inIframe && typeof window !== 'undefined') {
      for (const item of scanList) {
        const actualObj = fileObjectsRef.current[item.id] || fileObjects[item.id];
        const pDir = (item as any).parentDirHandle || (actualObj as any)?.parentDirHandle;
        if (pDir) {
          try {
            if (typeof pDir.queryPermission !== 'function' || (await pDir.queryPermission({ mode: 'readwrite' })) === 'granted') {
              continue;
            }
          } catch {}
        }
        const h = item.handle || fileHandlesRef.current[item.id] || (actualObj as any)?.handle;
        if (h) {
          standaloneHandle = h;
          break;
        }
      }
    }

    // 3. If a standalone SELECT FILE handle has no verified parentDirHandle, invoke showDirectoryPicker
    // on the VERY FIRST gesture-consuming await so standard Chrome on published HTTPS URLs can rename the file on disk!
    if (
      standaloneHandle &&
      !inIframe &&
      typeof window !== 'undefined' &&
      'showDirectoryPicker' in window
    ) {
      try {
        const pickedParentDir = await (window as any).showDirectoryPicker({
          mode: 'readwrite',
          startIn: standaloneHandle
        });
        if (pickedParentDir) {
          directoryHandleRef.current = pickedParentDir;
          (window as any).__ss_active_dir = pickedParentDir;
          setDirectoryHandle(pickedParentDir);
          setFolderName(pickedParentDir.name || '');
          saveDirHandleToIdb(pickedParentDir);
          const allTargetItems = Array.from(new Set([...(items || []), ...filesRef.current]));
          await attachMatchingParentDirs(allTargetItems, [pickedParentDir]);
          for (const it of allTargetItems) {
            if (!(it as any).parentDirHandle) {
              (it as any).parentDirHandle = pickedParentDir;
            }
            const fObj = fileObjectsRef.current[it.id];
            if (fObj && !(fObj as any).parentDirHandle) {
              (fObj as any).parentDirHandle = pickedParentDir;
            }
          }
          return pickedParentDir;
        }
      } catch {}
    }

    // 4. Now verify/request readwrite permission on existing handles (including IndexedDB grantedDirHandlesRef)
    await requestReadWriteOnHandles(activeTopDir || dirHandle, scanList);
    if (!renameWanted || inIframe || typeof window === 'undefined') {
      return activeTopDir || dirHandle;
    }

    const knownDirs = Array.from(new Set([
      activeTopDir,
      dirHandle,
      directoryHandleRef.current,
      directoryHandle,
      (window as any).__ss_active_dir,
      ...grantedDirHandlesRef.current
    ].filter(Boolean)));

    await attachMatchingParentDirs(scanList, knownDirs);

    return activeTopDir || dirHandle || directoryHandleRef.current;
  };

  // Layer 3 Guarantee: If Auto Rename is active and any file's internal metadata & table filename changed
  // while its on-disk filename (currentDiskFilename) remained unchanged (e.g., "1.jpg") because Chrome needed folder permission,
  // open a 1-click modal button so a single click immediately grants the parent folder and renames all files on disk!
  const promptOneClickDiskRenameIfPending = (targetList?: StockMetadata[]) => {
    if (isInIframeSafe() || typeof window === 'undefined' || !('showDirectoryPicker' in window)) return false;
    if (settingsRef.current.autoSyncFilenameWithTitle === false) return false;
    const list = (targetList && targetList.length > 0) ? targetList : filesRef.current;
    const unrenamedFiles = list.filter(f => {
      if (!f.title || !f.title.trim() || !f.filename) return false;
      const diskNm = ((f as any).currentDiskFilename || (f as any).initialDiskFilename || f.originalFilename || '').trim();
      if (!diskNm) return false;
      return diskNm.toLowerCase() !== f.filename.trim().toLowerCase();
    });
    if (unrenamedFiles.length === 0) return false;

    const sample = unrenamedFiles[0];
    const oldDiskNm = (sample as any).currentDiskFilename || sample.originalFilename || '1.jpg';
    setErrorModal({
      isOpen: true,
      filename: `Disk Rename Permission (${oldDiskNm} → ${sample.filename})`,
      message: `ফাইলের ভেতরে মেটাডাটা ১০০% বসে গেছে, কিন্তু পাবলিশড ব্রাউজারে ফোল্ডারের বাইরে মেইন ফাইলের নাম (${oldDiskNm}) পরিবর্তন করতে নিচের সবুজ বাটনে ১ বার ক্লিক করে ফোল্ডারটি Select/Allow করুন:`
    });
    return true;
  };

  const handleDirectorySelect = async (autoEmbedAfter?: 'image' | 'video' | 'eps' | 'all' | any) => {
    const validEmbedType = (typeof autoEmbedAfter === 'string' && ['image', 'video', 'eps', 'all'].includes(autoEmbedAfter))
      ? (autoEmbedAfter as 'image' | 'video' | 'eps' | 'all')
      : undefined;
    if (validEmbedType) {
      pendingEmbedTypeRef.current = validEmbedType;
    }

    if (fsApiBlocked || isInIframeSafe() || typeof window === 'undefined' || !('showDirectoryPicker' in window)) {
      const folderInput = folderInputRef.current || (document.getElementById('folder-upload') as HTMLInputElement | null);
      if (folderInput) {
        try {
          (folderInput as any).webkitdirectory = true;
          folderInput.setAttribute('webkitdirectory', '');
          folderInput.value = '';
          folderInput.click();
        } catch {}
      }
      return;
    }

    try {
      const dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
      if (!dirHandle) return;

      if (typeof dirHandle.queryPermission === 'function') {
        try {
          const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
          if (perm !== 'granted' && typeof dirHandle.requestPermission === 'function') {
            await dirHandle.requestPermission({ mode: 'readwrite' });
          }
        } catch {}
      }

      directoryHandleRef.current = dirHandle;
      (window as any).__ss_active_dir = dirHandle;
      setDirectoryHandle(dirHandle);
      setFolderName(dirHandle.name);
      saveDirHandleToIdb(dirHandle);

      setIsLoadingFiles(true);
      const collectedFiles: File[] = [];
      const handlesMap: Record<string, any> = {};
      const filesByNameMap = new Map<string, { file: File; handle: any; parentDir: any }>();

      const scanDir = async (currentDir: any, depth: number = 0) => {
        if (depth > 4) return;
        try {
          for await (const entry of currentDir.values()) {
            if (entry.kind === 'file') {
              const entryName = entry.name || '';
              if (!isSupportedStockAssetFilename(entryName)) continue;
              try {
                const rawDiskFile: File = await entry.getFile();
                // Detach immediately into RAM (100% original resolution) so Windows NTFS holds ZERO kFile lock!
                const fileObj: File = await detachFileToRam(rawDiskFile, entry, currentDir);
                collectedFiles.push(fileObj);
                handlesMap[fileObj.name] = entry;
                handlesMap[fileObj.name.toLowerCase()] = entry;
                const cleanKey = fileObj.name.toLowerCase().trim();
                filesByNameMap.set(cleanKey, { file: fileObj, handle: entry, parentDir: currentDir });
                const extOnly = cleanKey.includes('.') ? cleanKey.split('.').pop() : '';
                const noExtKey = cleanKey.replace(/\.[^/.]+$/, '');
                if (noExtKey && extOnly) {
                  filesByNameMap.set(`${noExtKey}::${extOnly}`, { file: fileObj, handle: entry, parentDir: currentDir });
                }
              } catch (fErr) {
                console.warn("Could not read file entry:", entry.name, fErr);
              }
            } else if (entry.kind === 'directory' && depth < 4) {
              const subName = (entry.name || '').toLowerCase();
              if (!subName.startsWith('.')) {
                try {
                  await scanDir(entry, depth + 1);
                } catch {}
              }
            }
          }
        } catch (iterErr) {
          console.warn("Directory scan warning:", iterErr);
        }
      };

      await scanDir(dirHandle, 0);

      if (collectedFiles.length === 0) {
        setIsLoadingFiles(false);
        showNotification(`"${dirHandle.name}" ফোল্ডারে কোনো ফাইল পাওয়া যায়নি।`, 'info');
        return;
      }

      // Check if existing workspace already has these files (e.g. synced from Preview or already generated with AI metadata).
      // If so, preserve 100% of their generated Title, Keywords, Description, Category, Rating & Filename, and attach disk handles!
      const existingWorkspace = filesRef.current;
      let matchedExistingCount = 0;
      if (existingWorkspace.length > 0) {
        for (const ex of existingWorkspace) {
          const exExt = (ex.fileType || (ex.originalFilename || ex.filename || '').split('.').pop() || '').toLowerCase().trim();
          const rawCands = [
            ex.originalFilename,
            (ex as any).initialDiskFilename,
            (ex as any).currentDiskFilename,
            ex.filename
          ].filter(Boolean).map(s => String(s).toLowerCase().trim());
          const candsWithExtSafe = [
            ...rawCands,
            ...(exExt ? rawCands.map(c => `${c.replace(/\.[^/.]+$/, '')}::${exExt}`) : [])
          ];
          if (candsWithExtSafe.some(c => filesByNameMap.has(c))) {
            matchedExistingCount++;
          }
        }
      }

      if (matchedExistingCount > 0) {
        const updatedObjs: Record<string, File> = { ...fileObjectsRef.current };
        const mergedFiles = existingWorkspace.map(ex => {
          const exExt = (ex.fileType || (ex.originalFilename || ex.filename || '').split('.').pop() || '').toLowerCase().trim();
          const rawCands = [
            ex.originalFilename,
            (ex as any).initialDiskFilename,
            (ex as any).currentDiskFilename,
            ex.filename
          ].filter(Boolean).map(s => String(s).toLowerCase().trim());
          const candsWithExtSafe = [
            ...rawCands,
            ...(exExt ? rawCands.map(c => `${c.replace(/\.[^/.]+$/, '')}::${exExt}`) : [])
          ];

          let foundMatch: { file: File; handle: any; parentDir: any } | undefined;
          for (const c of candsWithExtSafe) {
            if (filesByNameMap.has(c)) {
              foundMatch = filesByNameMap.get(c);
              break;
            }
          }

          if (foundMatch) {
            updatedObjs[ex.id] = foundMatch.file;
            fileHandlesRef.current[ex.id] = foundMatch.handle;
            const mergedItem: StockMetadata = {
              ...ex,
              originalFilename: foundMatch.file.name,
              handle: foundMatch.handle,
            };
            (mergedItem as any).initialDiskFilename = foundMatch.file.name;
            (mergedItem as any).currentDiskFilename = foundMatch.file.name;
            (mergedItem as any).parentDirHandle = foundMatch.parentDir;

            const fExt = (foundMatch.file.name.split('.').pop() || '').toLowerCase();
            if (!ex.previewUrl || isPlaceholderVectorPreview(ex.previewUrl)) {
              if (['eps', 'ai', 'svg'].includes(fExt)) {
                enqueueAssetThumbnail(() => fExt === 'svg' ? renderSvgThumbnail(foundMatch.file) : extractEpsThumbnail(foundMatch.file, false)).then(thumb => {
                  if (thumb && !isPlaceholderVectorPreview(thumb)) {
                    setFiles(prev => prev.map(item => item.id === ex.id ? { ...item, previewUrl: thumb } : item));
                    const t = filesRef.current.find(item => item.id === ex.id);
                    if (t) t.previewUrl = thumb;
                  }
                }).catch(() => {});
              } else if (['psd', 'psb'].includes(fExt)) {
                enqueueAssetThumbnail(() => extractPsdThumbnail(foundMatch.file, false)).then(thumb => {
                  if (thumb && !isPlaceholderVectorPreview(thumb)) {
                    setFiles(prev => prev.map(item => item.id === ex.id ? { ...item, previewUrl: thumb } : item));
                    const t = filesRef.current.find(item => item.id === ex.id);
                    if (t) t.previewUrl = thumb;
                  }
                }).catch(() => {});
              } else if (foundMatch.file.type.startsWith('image/')) {
                enqueueMemoryThumbnail(foundMatch.file).then(thumb => {
                  if (thumb) {
                    setFiles(prev => prev.map(item => item.id === ex.id ? { ...item, previewUrl: thumb } : item));
                    const t = filesRef.current.find(item => item.id === ex.id);
                    if (t) t.previewUrl = thumb;
                  }
                });
              }
            }
            return mergedItem;
          }
          return ex;
        });

        fileObjectsRef.current = updatedObjs;
        filesRef.current = mergedFiles;
        setFileObjects(updatedObjs);
        setFiles(mergedFiles);
        setIsLoadingFiles(false);

        const autoEmbed = validEmbedType || pendingEmbedTypeRef.current;
        if (autoEmbed || mergedFiles.some(f => f.title && f.title.trim().length > 0)) {
          pendingEmbedTypeRef.current = null;
          await handleEmbed(autoEmbed || 'all');
        }
        return;
      }

      revokeAllBlobUrlsForFile();
      filesRef.current = [];
      fileObjectsRef.current = {};
      fileHandlesRef.current = {};
      setFiles([]);
      setFileObjects({});
      handleFilesAdded(collectedFiles, handlesMap);
    } catch (err: any) {
      setIsLoadingFiles(false);
      if (err?.name === 'AbortError') {
        return;
      }
      console.warn("showDirectoryPicker restricted:", err);
      const errMsg = String(err?.message || err || '').toLowerCase();
      const isPolicyOrFrameBlock =
        errMsg.includes('cross origin') ||
        errMsg.includes('sub frame') ||
        errMsg.includes('permissions policy') ||
        errMsg.includes('not allowed in this context');

      if (isPolicyOrFrameBlock) {
        setFsApiBlocked(true);
        setErrorModal({
          isOpen: true,
          filename: 'Browser Picker Fallback',
          message: 'এই হোস্ট বা ব্রাউজারে ডিরেক্ট ফোল্ডার API সীমাবদ্ধ। সরাসরি মেইন ফাইলে Embed করতে ওপরের NEW TAB বাটনে ক্লিক করে নতুন ট্যাবে খুলুন:'
        });
        return;
      }

      setErrorModal({
        isOpen: true,
        filename: 'Folder Permission (Desktop / Downloads Direct Write)',
        message: 'আপনার ফোল্ডারটি Desktop, Downloads বা Documents-এর ভেতরে থাকায় ব্রাউজার সরাসরি ফোল্ডার মোডে রাইট ব্লক করেছে। সরাসরি আপনার মেইন ফাইলে মেটাডাটা বসাতে ও ফাইল রিনেম করতে নিচের সবুজ বাটনে ক্লিক করে ফোল্ডারের সব ফাইল একসাথে সিলেক্ট করুন (Ctrl+A চেপে Open দিন):'
      });
    }
  };

  const handleFileSelectDirect = async () => {
    if (fsApiBlocked || isInIframeSafe() || typeof window === 'undefined' || !('showOpenFilePicker' in window)) {
      const input = fileInputRef.current || (document.getElementById('file-upload') as HTMLInputElement | null);
      if (input) {
        try {
          input.value = '';
          input.click();
        } catch {}
      }
      return;
    }

    try {
      const fileHandles = await (window as any).showOpenFilePicker({
        multiple: true,
        types: [
          {
            description: 'Stock Media Assets (Images, PSD, EPS/AI/SVG Vectors, Videos)',
            accept: {
              'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.bmp', '.gif', '.svg', '.psd', '.psb'],
              'application/postscript': ['.eps', '.ai'],
              'video/*': ['.mp4', '.mov', '.avi', '.mkv', '.webm', '.m4v', '.wmv']
            }
          }
        ]
      });
      if (!fileHandles || fileHandles.length === 0) return;

      setIsLoadingFiles(true);
      const pickedFiles: File[] = [];
      const handlesMap: Record<string, any> = {};
      const filesByNameMap = new Map<string, { file: File; handle: any; parentDir?: any }>();

      // Helper to locate file inside a granted dir (root or up to 3 subfolder levels) without opening .getFile() locks!
      const findInMatchedDir = async (dirCursor: any, targetName: string, origFh: any, depth: number = 0): Promise<{ dir: any; fh: any } | null> => {
        if (!dirCursor || depth > 3) return null;
        if (origFh && typeof dirCursor.resolve === 'function') {
          try {
            const relParts: string[] | null = await dirCursor.resolve(origFh);
            if (Array.isArray(relParts) && relParts.length > 0) {
              let subCursor = dirCursor;
              for (let p = 0; p < relParts.length - 1; p++) {
                subCursor = await subCursor.getDirectoryHandle(relParts[p]);
              }
              const exactName = relParts[relParts.length - 1];
              const resolvedFh = await subCursor.getFileHandle(exactName);
              return { dir: subCursor, fh: resolvedFh || origFh };
            }
          } catch {}
        }
        try {
          const checkFh = await dirCursor.getFileHandle(targetName);
          if (checkFh) {
            if (typeof checkFh.isSameEntry === 'function') {
              try {
                if (await checkFh.isSameEntry(origFh)) return { dir: dirCursor, fh: checkFh };
              } catch {}
            } else {
              return { dir: dirCursor, fh: checkFh };
            }
          }
        } catch {}
        if (depth < 3 && typeof dirCursor.values === 'function') {
          try {
            for await (const entry of dirCursor.values()) {
              if (entry.kind === 'directory' && !(entry.name || '').startsWith('.')) {
                const subMatch = await findInMatchedDir(entry, targetName, origFh, depth + 1);
                if (subMatch) return subMatch;
              }
            }
          } catch {}
        }
        return null;
      };

      // Silently check if we already have any verified folder handle in memory or IndexedDB that contains these files
      // Request directory permission BEFORE file handle permission so transient user activation is never consumed first!
      const candidateDirs: any[] = [];
      const activeMemDir = directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);
      if (activeMemDir) candidateDirs.push(activeMemDir);
      if (!isInIframeSafe()) {
        try {
          const persisted = await loadDirHandleFromIdb();
          if (persisted && !candidateDirs.includes(persisted)) candidateDirs.push(persisted);
          for (const d of grantedDirHandlesRef.current) {
            if (d && !candidateDirs.includes(d)) candidateDirs.push(d);
          }
        } catch {}
      }

      const grantedDirs: any[] = [];
      const promptDirs: any[] = [];
      for (const d of candidateDirs) {
        try {
          if (typeof d.queryPermission === 'function') {
            const qp = await d.queryPermission({ mode: 'readwrite' });
            if (qp === 'granted') {
              grantedDirs.push(d);
            } else {
              promptDirs.push(d);
            }
          } else {
            grantedDirs.push(d);
          }
        } catch {}
      }

      // Check if the first file is already inside an already-granted dir; if not, re-request readwrite on persisted promptDirs FIRST
      let firstMatchedInGranted = false;
      if (fileHandles[0] && grantedDirs.length > 0) {
        for (const gDir of grantedDirs) {
          const m = await findInMatchedDir(gDir, fileHandles[0].name || '', fileHandles[0], 0);
          if (m) {
            firstMatchedInGranted = true;
            break;
          }
        }
      }
      if (!firstMatchedInGranted && promptDirs.length > 0) {
        for (const pDir of promptDirs) {
          try {
            if (typeof pDir.requestPermission === 'function') {
              const req = await pDir.requestPermission({ mode: 'readwrite' });
              if (req === 'granted') {
                grantedDirs.push(pDir);
                if (fileHandles[0]) {
                  const m = await findInMatchedDir(pDir, fileHandles[0].name || '', fileHandles[0], 0);
                  if (m) break;
                }
              }
            }
          } catch {}
        }
      }

      let userDeclinedFilePerm = false;
      let anyMatchedParentDir: any = null;

      for (const fh of fileHandles) {
        try {
          if (!isSupportedStockAssetFilename(fh?.name || '')) continue;
          const rawDiskFile: File = await fh.getFile();
          if (!isSupportedStockAssetFilename(rawDiskFile.name, rawDiskFile.type)) continue;

          // Detach immediately into RAM (100% original resolution) so Windows NTFS holds ZERO kFile lock!
          const f: File = await detachFileToRam(rawDiskFile, fh, null);

          let effectiveHandle = fh;
          let matchedParentDir: any = null;
          for (const gDir of grantedDirs) {
            const matched = await findInMatchedDir(gDir, f.name, fh, 0);
            if (matched) {
              effectiveHandle = matched.fh;
              matchedParentDir = matched.dir;
              anyMatchedParentDir = matched.dir;
              (f as any).parentDirHandle = matched.dir;
              break;
            }
          }

          if (!matchedParentDir && !userDeclinedFilePerm && typeof effectiveHandle.queryPermission === 'function') {
            try {
              const qp = await effectiveHandle.queryPermission({ mode: 'readwrite' });
              if (qp !== 'granted' && typeof effectiveHandle.requestPermission === 'function') {
                const req = await effectiveHandle.requestPermission({ mode: 'readwrite' });
                if (req !== 'granted') {
                  userDeclinedFilePerm = true;
                }
              }
            } catch {
              userDeclinedFilePerm = true;
            }
          }

          (f as any).handle = effectiveHandle;
          pickedFiles.push(f);
          handlesMap[f.name] = effectiveHandle;
          handlesMap[f.name.toLowerCase()] = effectiveHandle;
          const cleanKey = f.name.toLowerCase().trim();
          filesByNameMap.set(cleanKey, { file: f, handle: effectiveHandle, parentDir: matchedParentDir });
          const noExtKey = cleanKey.replace(/\.[^/.]+$/, '');
          if (noExtKey) {
            filesByNameMap.set(noExtKey, { file: f, handle: effectiveHandle, parentDir: matchedParentDir });
          }
        } catch (readErr) {
          console.warn("Could not read picked file:", readErr);
        }
      }

      if (pickedFiles.length === 0) {
        setIsLoadingFiles(false);
        return;
      }

      if (anyMatchedParentDir) {
        directoryHandleRef.current = anyMatchedParentDir;
        if (typeof window !== 'undefined') (window as any).__ss_active_dir = anyMatchedParentDir;
        setDirectoryHandle(anyMatchedParentDir);
        setFolderName(anyMatchedParentDir.name || `${pickedFiles.length} Files (Direct Disk Connected)`);
      } else {
        // Clear any stale unrelated top-level directoryHandle so resolveVerifiedParentDir never uses a wrong folder!
        directoryHandleRef.current = null;
        if (typeof window !== 'undefined') (window as any).__ss_active_dir = null;
        setDirectoryHandle(null);
        setFolderName(`${pickedFiles.length} Files (Direct Disk Connected)`);
      }

      // Check if existing workspace already has these files (with generated metadata)
      const existingWorkspace = filesRef.current;
      let matchedExistingCount = 0;
      if (existingWorkspace.length > 0) {
        for (const ex of existingWorkspace) {
          const rawCands = [
            ex.originalFilename,
            (ex as any).initialDiskFilename,
            (ex as any).currentDiskFilename,
            ex.filename
          ].filter(Boolean).map(s => String(s).toLowerCase().trim());
          const candsWithNoExt = [
            ...rawCands,
            ...rawCands.map(c => c.replace(/\.[^/.]+$/, ''))
          ];
          if (candsWithNoExt.some(c => filesByNameMap.has(c))) {
            matchedExistingCount++;
          }
        }
      }

      if (matchedExistingCount > 0) {
        const updatedObjs: Record<string, File> = { ...fileObjectsRef.current };
        const mergedFiles = existingWorkspace.map(ex => {
          const rawCands = [
            ex.originalFilename,
            (ex as any).initialDiskFilename,
            (ex as any).currentDiskFilename,
            ex.filename
          ].filter(Boolean).map(s => String(s).toLowerCase().trim());
          const candsWithNoExt = [
            ...rawCands,
            ...rawCands.map(c => c.replace(/\.[^/.]+$/, ''))
          ];

          let foundMatch: { file: File; handle: any; parentDir?: any } | undefined;
          for (const c of candsWithNoExt) {
            if (filesByNameMap.has(c)) {
              foundMatch = filesByNameMap.get(c);
              break;
            }
          }

          if (foundMatch) {
            updatedObjs[ex.id] = foundMatch.file;
            fileHandlesRef.current[ex.id] = foundMatch.handle;
            const mergedItem: StockMetadata = {
              ...ex,
              originalFilename: foundMatch.file.name,
              handle: foundMatch.handle
            };
            (mergedItem as any).initialDiskFilename = foundMatch.file.name;
            (mergedItem as any).currentDiskFilename = foundMatch.file.name;
            if (foundMatch.parentDir || (foundMatch.file as any).parentDirHandle) {
              (mergedItem as any).parentDirHandle = foundMatch.parentDir || (foundMatch.file as any).parentDirHandle;
            }
            const fExt = (foundMatch.file.name.split('.').pop() || '').toLowerCase();
            if ((!ex.previewUrl || isPlaceholderVectorPreview(ex.previewUrl)) && ['eps', 'ai', 'svg'].includes(fExt)) {
              enqueueAssetThumbnail(() => fExt === 'svg' ? renderSvgThumbnail(foundMatch!.file) : extractEpsThumbnail(foundMatch!.file, false)).then(thumb => {
                if (thumb && !isPlaceholderVectorPreview(thumb)) {
                  setFiles(prev => prev.map(item => item.id === ex.id ? { ...item, previewUrl: thumb } : item));
                  const t = filesRef.current.find(item => item.id === ex.id);
                  if (t) t.previewUrl = thumb;
                }
              }).catch(() => {});
            } else if ((!ex.previewUrl || isPlaceholderVectorPreview(ex.previewUrl)) && ['psd', 'psb'].includes(fExt)) {
              enqueueAssetThumbnail(() => extractPsdThumbnail(foundMatch!.file, false)).then(thumb => {
                if (thumb && !isPlaceholderVectorPreview(thumb)) {
                  setFiles(prev => prev.map(item => item.id === ex.id ? { ...item, previewUrl: thumb } : item));
                  const t = filesRef.current.find(item => item.id === ex.id);
                  if (t) t.previewUrl = thumb;
                }
              }).catch(() => {});
            }
            return mergedItem;
          }
          return ex;
        });

        fileObjectsRef.current = updatedObjs;
        filesRef.current = mergedFiles;
        setFileObjects(updatedObjs);
        setFiles(mergedFiles);
        setIsLoadingFiles(false);

        const autoEmbed = pendingEmbedTypeRef.current;
        if (autoEmbed || mergedFiles.some(f => f.title && f.title.trim().length > 0)) {
          pendingEmbedTypeRef.current = null;
          await handleEmbed(autoEmbed || 'all');
        }
        return;
      }

      handleFilesAdded(pickedFiles, handlesMap);
    } catch (err: any) {
      setIsLoadingFiles(false);
      if (err?.name === 'AbortError') return;
      const errMsg = String(err?.message || err || '').toLowerCase();
      if (errMsg.includes('cross origin') || errMsg.includes('sub frame') || errMsg.includes('permissions policy')) {
        setFsApiBlocked(true);
      }
      const input = fileInputRef.current || (document.getElementById('file-upload') as HTMLInputElement | null);
      if (input) {
        try {
          input.value = '';
          input.click();
        } catch {}
      }
    }
  };

  const handleBulkEmbed = async () => {
    if (!('showDirectoryPicker' in window)) {
      showNotification("Your browser doesn't support folder access. Please use Chrome or Edge.", 'error');
      return;
    }

    try {
      // @ts-ignore
      const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
      setDirectoryHandle(dirHandle);
      directoryHandleRef.current = dirHandle;
      saveDirHandleToIdb(dirHandle);
      
      const newItems: StockMetadata[] = [];
      const newFileObjects: Record<string, File> = {};

      for await (const entry of dirHandle.values()) {
        if (entry.kind === 'file') {
          const rawFile = await entry.getFile();
          const file = await detachFileToRam(rawFile, entry, dirHandle);
          const ext = file.name.split('.').pop()?.toLowerCase() || '';
          if (['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'eps', 'ai', 'svg', 'psd', 'psb', 'mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext)) {
            const id = Math.random().toString(36).substr(2, 9);
            newFileObjects[id] = file;
            const itemObj: StockMetadata = {
              id,
              filename: file.name,
              originalFilename: file.name,
              title: '',
              description: '',
              keywords: '',
              rating: 5,
              status: 'pending',
              fileType: ext,
              previewUrl: undefined,
              handle: entry
            };
            (itemObj as any).initialDiskFilename = file.name;
            (itemObj as any).currentDiskFilename = file.name;
            (itemObj as any).parentDirHandle = dirHandle;
            if (file.type.startsWith('image/')) {
              enqueueMemoryThumbnail(file).then(thumb => {
                if (thumb) {
                  setFiles(prev => prev.map(it => it.id === id ? { ...it, previewUrl: thumb } : it));
                  const t = filesRef.current.find(it => it.id === id);
                  if (t) t.previewUrl = thumb;
                }
              }).catch(() => {});
            }
            newItems.push(itemObj);
          }
        }
      }

      if (newItems.length === 0) {
        showNotification("No supported images or EPS files found in this folder.", 'info');
        return;
      }

      setFileObjects(prev => ({ ...prev, ...newFileObjects }));
      setFiles(prev => [...newItems, ...prev]);

    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error("Bulk embed failed:", err);
      }
    }
  };

  const downloadQueueRef = useRef<Array<{ blob: Blob; filename: string }>>([]);
  const isDownloadingRef = useRef(false);

  const processDownloadQueue = () => {
    if (isDownloadingRef.current || downloadQueueRef.current.length === 0) return;
    isDownloadingRef.current = true;
    const item = downloadQueueRef.current.shift()!;
    try {
      const url = URL.createObjectURL(item.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        if (a.parentNode) document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 1000);
    } catch (e) {
      console.warn("Direct file download trigger error:", e);
    }
    setTimeout(() => {
      isDownloadingRef.current = false;
      processDownloadQueue();
    }, 200);
  };

  const triggerDirectFileDownload = (blob: Blob, filename: string) => {
    downloadQueueRef.current.push({ blob, filename });
    processDownloadQueue();
  };

  const saveMetadataToLocalFile = async (
    id: string, 
    metadata: Partial<StockMetadata>, 
    dirHandle?: any, 
    _shouldDownload: boolean = false,
    forceRename: boolean = false
  ): Promise<{ 
    success: boolean; 
    writtenInPlace: boolean; 
    renamedOnDisk?: boolean; 
    downloaded?: boolean; 
    blob: Blob; 
    companionBlob?: Blob | null;
    companionFilename?: string;
    companionId?: string | null;
    companionWrittenInPlace?: boolean;
    companionRenamedOnDisk?: boolean;
    filename: string; 
    title?: string; 
    description?: string; 
    keywords?: string 
  } | null> => {
    const fileMetadata = filesRef.current.find(f => f.id === id) || files.find(f => f.id === id);
    if (!fileMetadata) return null;

    let actualFile = fileObjectsRef.current[id] || fileObjects[id];
    const targetDir = (fileMetadata as any).parentDirHandle || (actualFile as any)?.parentDirHandle || dirHandle || directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);
    let origHandle = metadata.handle || fileMetadata.handle || fileHandlesRef.current[id] || (actualFile as any)?.handle;

    // CRITICAL WINDOWS NTFS UNLOCK + 100% ORIGINAL RESOLUTION:
    // Do NOT call origHandle.getFile() when actualFile is already loaded in RAM (fileObjectsRef.current[id]),
    // because calling origHandle.getFile() right before writeAndRenameZeroDuplicate opens a live Windows NTFS kFile read lock
    // that prevents parentDir.removeEntry(oldName) and FileSystemFileHandle.move() from renaming the file on disk!
    if ((!actualFile || actualFile.size <= 100) && origHandle && typeof origHandle.getFile === 'function') {
      try {
        const freshDiskFile = await origHandle.getFile();
        if (freshDiskFile && freshDiskFile.size > 100) {
          const detached = await detachFileToRam(freshDiskFile, origHandle, (actualFile as any)?.parentDirHandle || targetDir);
          actualFile = detached;
          fileObjectsRef.current[id] = detached;
        }
      } catch (hErr) {
        console.warn("Could not retrieve file from handle in saveMetadataToLocalFile:", hErr);
      }
    } else if (actualFile && !(actualFile as any).__detachedInRam) {
      actualFile = await detachFileToRam(actualFile, origHandle, (actualFile as any)?.parentDirHandle || targetDir);
      fileObjectsRef.current[id] = actualFile;
    }

    if ((!actualFile || actualFile.size < 100 || !origHandle) && targetDir && typeof targetDir.getFileHandle === 'function') {
      const candidateNames = [
        (fileMetadata as any).currentDiskFilename,
        (fileMetadata as any).initialDiskFilename,
        fileMetadata.originalFilename,
        fileMetadata.filename
      ].filter(Boolean) as string[];

      for (const name of candidateNames) {
        try {
          const fh = await targetDir.getFileHandle(name);
          if (fh) {
            origHandle = fh;
            fileMetadata.handle = fh;
            fileHandlesRef.current[id] = fh;
            if (!actualFile || actualFile.size < 100) {
              const diskF = await fh.getFile();
              if (diskF && diskF.size > 100) {
                const detached = await detachFileToRam(diskF, fh, targetDir);
                actualFile = detached;
                fileObjectsRef.current[id] = detached;
              }
            }
            break;
          }
        } catch {}
      }
    }

    const fallbackExt = fileMetadata.fileType || (actualFile ? actualFile.name.split('.').pop() : 'jpg') || 'jpg';
    const originalFilename = fileMetadata.originalFilename || (actualFile ? actualFile.name : `stock_${id}.${fallbackExt}`);

    try {
      // 1. Ensure Title, Description, and Keywords are immediately populated
      let titleVal = (metadata.title || fileMetadata.title || '').trim();
      let kwVal = (metadata.keywords || fileMetadata.keywords || '').trim();
      let descVal = (metadata.description || fileMetadata.description || '').trim();
      let catVal = (metadata.category || fileMetadata.category || '').trim();
      let ratingVal = (metadata.rating !== undefined && metadata.rating > 0)
        ? metadata.rating
        : (fileMetadata.rating !== undefined && fileMetadata.rating > 0) ? fileMetadata.rating : 5;

      if (!titleVal) {
        titleVal = (fileMetadata.originalFilename || fileMetadata.filename || 'stock_asset')
          .replace(/\.[^/.]+$/, '')
          .replace(/[-_]+/g, ' ')
          .trim();
      }
      if (!descVal) {
        descVal = titleVal;
      }

      kwVal = kwVal
        .split(',')
        .map(k => k.trim())
        .filter(k => k && !['universal', 'marketplace', 'marketplaces'].includes(k.toLowerCase()))
        .join(', ');

      const allowRename = forceRename || (settingsRef.current.autoSyncFilenameWithTitle !== false);
      const preservedOriginalName =
        (fileMetadata as any).currentDiskFilename ||
        origHandle?.name ||
        (fileMetadata as any).initialDiskFilename ||
        originalFilename;

      // Determine target filename: only rename to title when Auto Rename is checked (or explicit manual rename)
      let targetFilename = preservedOriginalName;
      if (allowRename) {
        let baseForTarget = '';
        if (titleVal && titleVal.trim()) {
          baseForTarget = titleVal.trim();
        } else if (metadata.filename && metadata.filename.trim() && metadata.filename.trim() !== originalFilename) {
          baseForTarget = metadata.filename.trim();
        } else if (fileMetadata.filename && fileMetadata.filename.trim() && fileMetadata.filename.trim() !== originalFilename) {
          baseForTarget = fileMetadata.filename.trim();
        } else {
          baseForTarget = titleVal || originalFilename;
        }

        targetFilename = sanitizeStockFilename(
          baseForTarget,
          originalFilename,
          fallbackExt,
          settingsRef.current.filenameFormat || 'exact_title'
        );

        // Ensure targetFilename is unique among other files in the workspace
        const extMatchTmp = targetFilename.match(/(\.[^/.]+)$/);
        const extPartTmp = extMatchTmp ? extMatchTmp[1] : `.${fallbackExt}`;
        const stemPartTmp = extMatchTmp ? targetFilename.slice(0, -extPartTmp.length) : targetFilename;
        let collisionIdx = 2;
        while (
          filesRef.current.some(
            other => other.id !== id && (other.filename || '').toLowerCase() === targetFilename.toLowerCase()
          )
        ) {
          targetFilename = `${stemPartTmp} ${collisionIdx}${extPartTmp}`;
          collisionIdx++;
        }
      }

      const extMatch = targetFilename.match(/(\.[^/.]+)$/);
      const extPart = extMatch ? extMatch[1] : `.${fallbackExt}`;

      // 2. Embed IPTC, EXIF, and XMP directly into the file blob in memory BEFORE touching disk
      let outputBlob: Blob;
      if (actualFile && actualFile.size > 0) {
        try {
          outputBlob = await prepareEmbeddedBlob(actualFile, { 
            ...fileMetadata, 
            ...metadata, 
            filename: targetFilename,
            rating: ratingVal,
            title: titleVal,
            description: descVal,
            keywords: kwVal,
            category: catVal
          });
        } catch (embErr) {
          console.warn("Embed failed, falling back to original file:", embErr);
          outputBlob = actualFile;
        }
      } else {
        outputBlob = new Blob([], { type: 'image/jpeg' });
      }

      // Release all open blob: URL locks on the underlying Windows NTFS file before writing or renaming on disk!
      revokeAllBlobUrlsForFile(id);
      if (fileMetadata.previewUrl && fileMetadata.previewUrl.startsWith('blob:')) {
        const oldBlobUrl = fileMetadata.previewUrl;
        try {
          if (actualFile && actualFile.type.startsWith('image/')) {
            const memThumb = await createFastMemoryThumbnail(actualFile);
            if (memThumb) {
              fileMetadata.previewUrl = memThumb;
            }
          }
        } catch {}
        try {
          URL.revokeObjectURL(oldBlobUrl);
        } catch {}
      }

      let writtenInPlace = false;
      let renamedOnDisk = false;
      let companionJpgBlobResult: Blob | null = null;
      let companionJpgFilenameResult: string | undefined = undefined;
      let companionWorkspaceId: string | null = null;
      let companionWrittenOnDisk = false;
      let companionRenamedOnDisk = false;

      // Helper: Verify the exact immediate parent directory, on-disk filename, and directory-scoped child handle
      // without EVER calling .getFile() (which would lock the file on Windows NTFS!).
      const resolveVerifiedParentDir = async (
        candidateDir: any,
        handle: any,
        fallbackDiskName: string
      ): Promise<{ parentDir: any | null; diskName: string; dirFileHandle: any | null }> => {
        const checkName = handle?.name || fallbackDiskName;
        const altNames = Array.from(new Set([
          (fileMetadata as any).currentDiskFilename,
          (fileMetadata as any).initialDiskFilename,
          fileMetadata.originalFilename,
          checkName,
          fallbackDiskName
        ].filter(Boolean) as string[]));

        // 0. Ensure persisted directory handles from IndexedDB are loaded into grantedDirHandlesRef
        if (grantedDirHandlesRef.current.length === 0 && !isInIframeSafe()) {
          try {
            const idbDir = await loadDirHandleFromIdb();
            if (idbDir && !grantedDirHandlesRef.current.includes(idbDir)) {
              grantedDirHandlesRef.current = [idbDir, ...grantedDirHandlesRef.current];
            }
          } catch {}
        }

        const allDirs = Array.from(new Set([
          candidateDir,
          (fileMetadata as any).parentDirHandle,
          directoryHandleRef.current,
          directoryHandle,
          typeof window !== 'undefined' ? (window as any).__ss_active_dir : null,
          ...grantedDirHandlesRef.current
        ].filter(Boolean)));

        // 1. Fast path: handle originated inside one of allDirs (or nested subfolder)
        for (const dResolve of allDirs) {
          if (handle && typeof dResolve.resolve === 'function') {
            try {
              const relParts: string[] | null = await dResolve.resolve(handle);
              if (Array.isArray(relParts) && relParts.length > 0) {
                let dirCursor = dResolve;
                for (let p = 0; p < relParts.length - 1; p++) {
                  dirCursor = await dirCursor.getDirectoryHandle(relParts[p]);
                }
                const exactName = relParts[relParts.length - 1];
                const tryInSub = Array.from(new Set([exactName, ...altNames].filter(Boolean)));
                for (const candNm of tryInSub) {
                  try {
                    const childHandle = await dirCursor.getFileHandle(candNm);
                    if (childHandle) {
                      return { parentDir: dirCursor, diskName: childHandle.name || candNm, dirFileHandle: childHandle };
                    }
                  } catch {}
                }
                return { parentDir: dirCursor, diskName: exactName, dirFileHandle: handle };
              }
            } catch {}
          }
        }

        // 2. Cross-picker / IndexedDB verified lookup without calling .getFile()
        if (allDirs.length > 0 && altNames.length > 0) {
          const verifyEntryMatch = async (foundHandle: any): Promise<boolean> => {
            if (!handle) return true;
            if (typeof foundHandle.isSameEntry === 'function') {
              try {
                return Boolean(await foundHandle.isSameEntry(handle));
              } catch {
                return false;
              }
            }
            return true;
          };

          const searchDirRecursive = async (
            dirCursor: any,
            depth: number
          ): Promise<{ parentDir: any; diskName: string; dirFileHandle: any } | null> => {
            if (depth > 3 || !dirCursor || typeof dirCursor.getFileHandle !== 'function') return null;
            for (const candNm of altNames) {
              try {
                const exactFh = await dirCursor.getFileHandle(candNm);
                if (exactFh && (await verifyEntryMatch(exactFh))) {
                  return { parentDir: dirCursor, diskName: exactFh.name || candNm, dirFileHandle: exactFh };
                }
              } catch {}
            }

            if (typeof dirCursor.values === 'function') {
              const targetLowerSet = new Set(altNames.map(n => n.toLowerCase()));
              const subDirs: any[] = [];
              try {
                for await (const entry of dirCursor.values()) {
                  if (entry.kind === 'file') {
                    if (targetLowerSet.has((entry.name || '').toLowerCase())) {
                      if (await verifyEntryMatch(entry)) {
                        return { parentDir: dirCursor, diskName: entry.name || checkName, dirFileHandle: entry };
                      }
                    }
                  } else if (entry.kind === 'directory' && depth < 3 && !(entry.name || '').startsWith('.')) {
                    subDirs.push(entry);
                  }
                }
              } catch {}
              for (const sd of subDirs) {
                const nested = await searchDirRecursive(sd, depth + 1);
                if (nested) return nested;
              }
            }
            return null;
          };

          for (const d of allDirs) {
            try {
              if (typeof d.queryPermission === 'function') {
                const qp = await d.queryPermission({ mode: 'readwrite' });
                if (qp !== 'granted' && typeof d.requestPermission === 'function') {
                  try { await d.requestPermission({ mode: 'readwrite' }); } catch {}
                }
              }
            } catch {}
            const verified = await searchDirRecursive(d, 0);
            if (verified) return verified;
          }
        }

        // Only fall back to candidateDir if handle was null; NEVER return an unverified folder when handle was not found inside it!
        return { parentDir: !handle ? (candidateDir || null) : null, diskName: checkName || fallbackDiskName, dirFileHandle: null };
      };

      // Helper: Zero-Duplicate Main-File Write + Reliable In-Place Rename on Disk
      const writeAndRenameZeroDuplicate = async (params: {
        blob: Blob;
        handle: any;
        candidateDir: any;
        currentName: string;
        desiredName: string;
        shouldRename: boolean;
      }): Promise<{ written: boolean; renamed: boolean; finalHandle: any; finalName: string; verifiedParentDir: any | null }> => {
        const { blob, candidateDir, currentName, desiredName, shouldRename } = params;
        const handle = params.handle;

        // Materialize embedded bytes into pure RAM Uint8Array BEFORE touching disk
        const rawBytes = new Uint8Array(await blob.arrayBuffer());

        const { parentDir, diskName, dirFileHandle } = await resolveVerifiedParentDir(
          candidateDir,
          handle,
          currentName
        );
        let actualOldName = diskName || currentName;

        // If parentDir is verified and shouldRename is true, check if any original/initial disk filename (e.g. "1.jpg")
        // still exists on disk in parentDir; if so, force actualOldName to that existing file so it is guaranteed to be renamed/removed!
        if (parentDir && typeof parentDir.getFileHandle === 'function' && shouldRename && desiredName) {
          const legacyCandidates = Array.from(new Set([
            actualOldName,
            (fileMetadata as any).currentDiskFilename,
            (fileMetadata as any).initialDiskFilename,
            fileMetadata.originalFilename,
            currentName,
            handle?.name,
            dirFileHandle?.name
          ].filter(Boolean) as string[])).filter(nm => nm.toLowerCase() !== desiredName.toLowerCase());

          for (const legacyNm of legacyCandidates) {
            try {
              const existingLegacyFh = await parentDir.getFileHandle(legacyNm);
              if (existingLegacyFh) {
                actualOldName = existingLegacyFh.name || legacyNm;
                break;
              }
            } catch {}
          }
        }

        const exactSameName = Boolean(desiredName && actualOldName && desiredName === actualOldName);
        const caseInsensitiveSame = Boolean(desiredName && actualOldName && desiredName.toLowerCase() === actualOldName.toLowerCase());
        const wantRename = Boolean(shouldRename && desiredName && actualOldName && !caseInsensitiveSame);

        if (parentDir && typeof parentDir.queryPermission === 'function') {
          try {
            const qp = await parentDir.queryPermission({ mode: 'readwrite' });
            if (qp !== 'granted' && typeof parentDir.requestPermission === 'function') {
              await parentDir.requestPermission({ mode: 'readwrite' });
            }
          } catch {}
        }

        const activeHandle = dirFileHandle || handle;

        if (!parentDir && activeHandle && typeof activeHandle.queryPermission === 'function') {
          try {
            const qp = await activeHandle.queryPermission({ mode: 'readwrite' });
            if (qp !== 'granted' && typeof activeHandle.requestPermission === 'function') {
              await activeHandle.requestPermission({ mode: 'readwrite' });
            }
          } catch {}
        }

        // PATH 1: No rename needed (already has desired filename on disk, or autoSyncFilenameWithTitle disabled)
        if (!wantRename) {
          let targetHandle = activeHandle;
          if (!targetHandle && parentDir && typeof parentDir.getFileHandle === 'function') {
            try {
              targetHandle = await parentDir.getFileHandle(actualOldName);
            } catch {}
          }
          let movedCaseChange = false;
          if (shouldRename && !exactSameName && targetHandle && typeof (targetHandle as any).move === 'function') {
            try {
              await (targetHandle as any).move(desiredName);
              movedCaseChange = true;
            } catch {
              if (parentDir) {
                try {
                  await (targetHandle as any).move(parentDir, desiredName);
                  movedCaseChange = true;
                } catch {}
              }
            }
          }
          if (targetHandle && typeof targetHandle.createWritable === 'function') {
            try {
              const w = await targetHandle.createWritable({ keepExistingData: false });
              await w.write(rawBytes);
              await w.close();
              const resolvedName = targetHandle.name || (shouldRename && desiredName ? desiredName : actualOldName);
              const isRenamed = !shouldRename || exactSameName || caseInsensitiveSame || movedCaseChange;
              return { written: true, renamed: isRenamed, finalHandle: targetHandle, finalName: resolvedName, verifiedParentDir: parentDir };
            } catch (wErr) {
              console.warn("Direct in-place overwrite warning:", wErr);
            }
          }
          return { written: false, renamed: false, finalHandle: activeHandle, finalName: actualOldName, verifiedParentDir: parentDir };
        }

        const moveCandidates = Array.from(new Set([dirFileHandle, handle].filter(Boolean)));

        // PATH 2 (Primary when parentDir is available): Verified parent directory replace-in-place using pure RAM bytes
        // Works 100% reliably on ALL Windows Chrome/Edge versions (including published web URLs without experimental flags)
        // and avoids acquiring failed .move() locks on actualOldName prior to removeEntry!
        if (parentDir && typeof parentDir.getFileHandle === 'function') {
          let createdNewFile = false;
          try {
            let desiredAlreadyExisted = false;
            try {
              await parentDir.getFileHandle(desiredName);
              desiredAlreadyExisted = true;
            } catch {}

            const newHandle = await parentDir.getFileHandle(desiredName, { create: true });
            if (newHandle && typeof newHandle.createWritable === 'function') {
              const w = await newHandle.createWritable({ keepExistingData: false });
              await w.write(rawBytes);
              await w.close();
              createdNewFile = !desiredAlreadyExisted;

              // Delete the old file entry cleanly without calling getFileHandle(oldNm) inside the loop
              const oldNamesToTry = Array.from(
                new Set([
                  actualOldName,
                  currentName,
                  (fileMetadata as any).currentDiskFilename,
                  (fileMetadata as any).initialDiskFilename,
                  fileMetadata.originalFilename,
                  handle?.name,
                  dirFileHandle?.name
                ].filter(Boolean) as string[])
              ).filter(nm => nm.toLowerCase() !== desiredName.toLowerCase());

              let oldRemoved = oldNamesToTry.length === 0;
              for (let attempt = 0; attempt < 15 && !oldRemoved; attempt++) {
                let removedPrimary = false;
                for (const oldNm of oldNamesToTry) {
                  try {
                    await parentDir.removeEntry(oldNm);
                    if (oldNm.toLowerCase() === actualOldName.toLowerCase()) {
                      removedPrimary = true;
                    }
                  } catch (rmErr: any) {
                    const rmName = String(rmErr?.name || '');
                    if (rmName === 'NotFoundError' && oldNm.toLowerCase() === actualOldName.toLowerCase()) {
                      removedPrimary = true;
                    }
                  }
                }
                if (removedPrimary) {
                  oldRemoved = true;
                  break;
                }
                for (const rmH of moveCandidates) {
                  if (typeof (rmH as any).remove === 'function') {
                    try {
                      await (rmH as any).remove();
                      oldRemoved = true;
                      break;
                    } catch {}
                  }
                }
                if (oldRemoved) break;
                await new Promise(r => setTimeout(r, 90));
              }

              if (oldRemoved) {
                return { written: true, renamed: true, finalHandle: newHandle, finalName: desiredName, verifiedParentDir: parentDir };
              }

              await new Promise(r => setTimeout(r, 350));
              for (const oldNm of oldNamesToTry) {
                try {
                  await parentDir.removeEntry(oldNm);
                  oldRemoved = true;
                } catch (rmErr2: any) {
                  if (String(rmErr2?.name || '') === 'NotFoundError' && oldNm.toLowerCase() === actualOldName.toLowerCase()) {
                    oldRemoved = true;
                  }
                }
              }
              if (oldRemoved) {
                return { written: true, renamed: true, finalHandle: newHandle, finalName: desiredName, verifiedParentDir: parentDir };
              }

              if (createdNewFile) {
                try {
                  await parentDir.removeEntry(desiredName);
                } catch {}
              }
            }
          } catch (dirReplaceErr) {
            if (createdNewFile) {
              try {
                await parentDir.removeEntry(desiredName);
              } catch {}
            }
            console.warn("Directory replace fallback to direct main-file write:", dirReplaceErr);
          }
        }

        // PATH 3: Try atomic FileSystemFileHandle.move(desiredName) (works in Desktop EXE or when experimental flag is enabled)
        for (const mh of moveCandidates) {
          if (typeof (mh as any).move !== 'function') continue;
          let movedAtomically = false;
          for (let moveAttempt = 0; moveAttempt < 2; moveAttempt++) {
            try {
              await (mh as any).move(desiredName);
              movedAtomically = true;
              break;
            } catch (mvErr1: any) {
              if (parentDir) {
                try {
                  await (mh as any).move(parentDir, desiredName);
                  movedAtomically = true;
                  break;
                } catch {}
              }
              const errName = String(mvErr1?.name || '');
              const errMsg = String(mvErr1?.message || '').toLowerCase();
              if (errName === 'NotSupportedError' || errMsg.includes('not supported')) {
                break;
              }
            }
            await new Promise(r => setTimeout(r, 40));
          }

          if (movedAtomically) {
            let writableHandle = mh;
            if (parentDir && typeof parentDir.getFileHandle === 'function') {
              try {
                writableHandle = await parentDir.getFileHandle(desiredName);
              } catch {}
            }
            let writtenAfterMove = false;
            if (writableHandle && typeof writableHandle.createWritable === 'function') {
              for (let writeAttempt = 0; writeAttempt < 4; writeAttempt++) {
                try {
                  const w = await writableHandle.createWritable({ keepExistingData: false });
                  await w.write(rawBytes);
                  await w.close();
                  writtenAfterMove = true;
                  break;
                } catch (moveWriteErr) {
                  if (writeAttempt === 3) {
                    console.warn("Post-move write warning:", moveWriteErr);
                  }
                  await new Promise(r => setTimeout(r, 50));
                }
              }
            }
            return { written: writtenAfterMove, renamed: true, finalHandle: writableHandle, finalName: desiredName, verifiedParentDir: parentDir };
          }
        }

        // PATH 4: Write embedded bytes directly into activeHandle now, then attempt atomic move(desiredName)
        if (activeHandle && typeof activeHandle.createWritable === 'function') {
          try {
            const w = await activeHandle.createWritable({ keepExistingData: false });
            await w.write(rawBytes);
            await w.close();
            if (wantRename && typeof (activeHandle as any).move === 'function') {
              await new Promise(r => setTimeout(r, 60));
              try {
                await (activeHandle as any).move(desiredName);
                return { written: true, renamed: true, finalHandle: activeHandle, finalName: desiredName, verifiedParentDir: parentDir };
              } catch {}
            }
            return { written: true, renamed: false, finalHandle: activeHandle, finalName: actualOldName, verifiedParentDir: parentDir };
          } catch (directErr) {
            console.warn("Direct main-file write warning:", directErr);
          }
        }

        return { written: false, renamed: false, finalHandle: activeHandle, finalName: actualOldName, verifiedParentDir: parentDir };
      };

      // Only write to disk if we have valid non-empty embedded file bytes
      const currentDiskName = (fileMetadata as any).currentDiskFilename || origHandle?.name || (fileMetadata as any).initialDiskFilename || originalFilename;
      if (outputBlob && outputBlob.size > 100) {
        const desiredDiskFilename = allowRename ? targetFilename : currentDiskName;

        const mainWriteRes = await writeAndRenameZeroDuplicate({
          blob: outputBlob,
          handle: origHandle,
          candidateDir: targetDir,
          currentName: currentDiskName,
          desiredName: desiredDiskFilename,
          shouldRename: allowRename
        });

        writtenInPlace = mainWriteRes.written;
        renamedOnDisk = mainWriteRes.renamed;
        if (mainWriteRes.finalHandle) {
          origHandle = mainWriteRes.finalHandle;
          fileMetadata.handle = mainWriteRes.finalHandle;
          fileHandlesRef.current[id] = mainWriteRes.finalHandle;
        }
        if (mainWriteRes.verifiedParentDir) {
          (fileMetadata as any).parentDirHandle = mainWriteRes.verifiedParentDir;
        }
        if (mainWriteRes.written) {
          // CRITICAL: Only update currentDiskFilename to desiredDiskFilename when rename ACTUALLY succeeded on disk!
          // If PATH 4 wrote inside "1.jpg" without renaming on disk (renamed: false), keep currentDiskFilename as "1.jpg"
          // so subsequent Auto Rename / 1-click folder permission knows "1.jpg" still needs to be renamed on disk!
          (fileMetadata as any).currentDiskFilename = mainWriteRes.renamed ? mainWriteRes.finalName : currentDiskName;
          if (mainWriteRes.renamed || !allowRename) {
            targetFilename = mainWriteRes.finalName;
          }
        }

        // STAGE D (FREEPIK VECTOR / PSD + PREVIEW JPG PAIR SYNC — ZERO DUPLICATE):
        const lowerExt = extPart.replace(/^\./, '').toLowerCase();
        if (['eps', 'ai', 'svg', 'psd', 'psb'].includes(lowerExt)) {
          try {
            const origBaseNames = Array.from(new Set(
              [currentDiskName, originalFilename, fileMetadata.originalFilename, (fileMetadata as any).initialDiskFilename]
                .filter(Boolean)
                .map(n => String(n).replace(/\.[^/.]+$/, '').trim())
                .filter(Boolean)
            ));
            const finalStemPart = targetFilename.replace(/\.[^/.]+$/, '');
            const targetJpgFilename = `${finalStemPart}.jpg`;

            let compFile: File | null = null;
            let compHandle: any = null;
            let compOriginalName = '';
            let compWorkspaceItem: StockMetadata | undefined = undefined;
            let compDir: any = mainWriteRes.verifiedParentDir || targetDir;

            // 1. Check loaded workspace items for a matching JPG/JPEG preview
            for (const candBase of origBaseNames) {
              const candLower = candBase.toLowerCase();
              compWorkspaceItem = filesRef.current.find(other => {
                if (other.id === id) return false;
                const oExt = (other.fileType || other.filename.split('.').pop() || '').toLowerCase();
                if (!['jpg', 'jpeg'].includes(oExt)) return false;
                const oNames = [other.originalFilename, (other as any).initialDiskFilename, (other as any).currentDiskFilename, other.filename]
                  .filter(Boolean)
                  .map(n => String(n).replace(/\.[^/.]+$/, '').trim().toLowerCase());
                return oNames.includes(candLower);
              });
              if (compWorkspaceItem) {
                compFile = fileObjectsRef.current[compWorkspaceItem.id] || fileObjects[compWorkspaceItem.id] || null;
                compHandle = compWorkspaceItem.handle || fileHandlesRef.current[compWorkspaceItem.id] || (compFile as any)?.handle || null;
                compDir = (compWorkspaceItem as any).parentDirHandle || (compFile as any)?.parentDirHandle || mainWriteRes.verifiedParentDir || targetDir;
                compOriginalName = (compWorkspaceItem as any).currentDiskFilename || compHandle?.name || compWorkspaceItem.originalFilename || compWorkspaceItem.filename;
                break;
              }
            }

            // 2. Check compDir directly on disk for a matching .jpg/.jpeg preview
            if ((!compFile || !compHandle) && compDir && typeof compDir.getFileHandle === 'function') {
              const jpgExts = ['.jpg', '.jpeg', '.JPG', '.JPEG'];
              for (const candBase of origBaseNames) {
                if (compHandle && compFile) break;
                for (const je of jpgExts) {
                  try {
                    const fh = await compDir.getFileHandle(`${candBase}${je}`);
                    if (fh) {
                      compHandle = fh;
                      compOriginalName = fh.name || `${candBase}${je}`;
                      if (!compFile && typeof fh.getFile === 'function') {
                        const rawComp = await fh.getFile();
                        compFile = await detachFileToRam(rawComp, fh, compDir);
                      }
                      break;
                    }
                  } catch {}
                }
              }
            }

            if (compFile && compFile.size > 100) {
              if (compWorkspaceItem) {
                revokeAllBlobUrlsForFile(compWorkspaceItem.id);
              }
              const embeddedCompJpg = await embedMetadataInImageBlob(compFile, {
                title: titleVal,
                description: descVal,
                keywords: kwVal,
                category: catVal,
                rating: ratingVal
              });
              companionJpgBlobResult = embeddedCompJpg;

              const compRes = await writeAndRenameZeroDuplicate({
                blob: embeddedCompJpg,
                handle: compHandle,
                candidateDir: mainWriteRes.verifiedParentDir || compDir,
                currentName: compOriginalName,
                desiredName: allowRename ? targetJpgFilename : compOriginalName,
                shouldRename: allowRename
              });

              const finalCompName = compRes.written ? compRes.finalName : (allowRename ? targetJpgFilename : compOriginalName);
              companionJpgFilenameResult = finalCompName;
              const compWritten = compRes.written;
              companionRenamedOnDisk = compRes.renamed;
              if (compRes.finalHandle) compHandle = compRes.finalHandle;
              if (compRes.verifiedParentDir) compDir = compRes.verifiedParentDir;

              if (compWorkspaceItem) {
                companionWorkspaceId = compWorkspaceItem.id;
                companionWrittenOnDisk = compWritten;
                const updatedCompFile = new File([embeddedCompJpg], finalCompName, { type: 'image/jpeg' });
                (updatedCompFile as any).__detachedInRam = true;
                if (compHandle) (updatedCompFile as any).handle = compHandle;
                if (compDir) (updatedCompFile as any).parentDirHandle = compDir;
                fileObjectsRef.current[compWorkspaceItem.id] = updatedCompFile;
                setFileObjects(prev => ({ ...prev, [compWorkspaceItem!.id]: updatedCompFile }));
                if (compHandle) fileHandlesRef.current[compWorkspaceItem.id] = compHandle;
                const compIdx = filesRef.current.findIndex(x => x.id === compWorkspaceItem!.id);
                if (compIdx !== -1) {
                  filesRef.current[compIdx] = {
                    ...filesRef.current[compIdx],
                    title: titleVal,
                    description: descVal,
                    keywords: kwVal,
                    category: catVal,
                    rating: ratingVal,
                    filename: finalCompName,
                    status: compWritten ? 'saved' : 'completed',
                    handle: compHandle || filesRef.current[compIdx].handle
                  };
                  if (compWritten && compRes.renamed) (filesRef.current[compIdx] as any).currentDiskFilename = finalCompName;
                  if (compDir) (filesRef.current[compIdx] as any).parentDirHandle = compDir;
                }
                setFiles(prev => prev.map(x => x.id === compWorkspaceItem!.id ? {
                  ...x,
                  title: titleVal,
                  description: descVal,
                  keywords: kwVal,
                  category: catVal,
                  rating: ratingVal,
                  filename: finalCompName,
                  currentDiskFilename: (compWritten && compRes.renamed) ? finalCompName : (x as any).currentDiskFilename,
                  parentDirHandle: compDir || (x as any).parentDirHandle,
                  status: compWritten ? 'saved' : 'completed',
                  handle: compHandle || x.handle
                } as any : x));
              }
            }
          } catch (compErr) {
            console.warn("Freepik companion JPG sync warning:", compErr);
          }
        }

        // Update in-memory file object with the embedded bytes (marked as detached in RAM)
        const updatedFile = new File([outputBlob], targetFilename, { type: actualFile ? actualFile.type : 'image/jpeg' });
        (updatedFile as any).__detachedInRam = true;
        if (origHandle) (updatedFile as any).handle = origHandle;
        if (mainWriteRes.verifiedParentDir || targetDir) {
          (updatedFile as any).parentDirHandle = mainWriteRes.verifiedParentDir || targetDir;
        }
        fileObjectsRef.current[id] = updatedFile;
        setFileObjects(prev => ({ ...prev, [id]: updatedFile }));
      }

      const finalStatus = writtenInPlace ? 'saved' : 'completed';
      const verifiedDiskName = renamedOnDisk
        ? ((fileMetadata as any).currentDiskFilename || targetFilename)
        : (currentDiskName || (fileMetadata as any).initialDiskFilename || originalFilename);
      const verifiedDir = (fileMetadata as any).parentDirHandle || targetDir;

      const fRefIndex = filesRef.current.findIndex(f => f.id === id);
      if (fRefIndex !== -1) {
        filesRef.current[fRefIndex] = {
          ...filesRef.current[fRefIndex],
          title: titleVal,
          description: descVal,
          keywords: kwVal,
          category: catVal,
          rating: ratingVal,
          status: finalStatus,
          filename: targetFilename,
          originalFilename: filesRef.current[fRefIndex].originalFilename || originalFilename,
          handle: origHandle || filesRef.current[fRefIndex].handle,
          previewUrl: fileMetadata.previewUrl,
          errorMessage: undefined
        };
        (filesRef.current[fRefIndex] as any).currentDiskFilename = verifiedDiskName;
        if (verifiedDir) {
          (filesRef.current[fRefIndex] as any).parentDirHandle = verifiedDir;
        }
      }

      setFiles(prev => prev.map(f => f.id === id ? { 
        ...f, 
        title: titleVal,
        description: descVal,
        keywords: kwVal,
        category: catVal,
        rating: ratingVal,
        status: finalStatus, 
        filename: targetFilename,
        currentDiskFilename: verifiedDiskName,
        parentDirHandle: verifiedDir || (f as any).parentDirHandle,
        originalFilename: f.originalFilename || originalFilename,
        handle: origHandle || f.handle,
        previewUrl: fileMetadata.previewUrl || f.previewUrl,
        errorMessage: undefined 
      } as any : f));

      return {
        success: true,
        writtenInPlace,
        renamedOnDisk,
        downloaded: false,
        blob: outputBlob,
        companionBlob: companionJpgBlobResult,
        companionFilename: companionJpgFilenameResult,
        companionId: companionWorkspaceId,
        companionWrittenInPlace: companionWrittenOnDisk,
        companionRenamedOnDisk,
        filename: targetFilename,
        title: titleVal,
        description: descVal,
        keywords: kwVal
      };
    } catch (err: any) {
      console.warn("saveMetadataToLocalFile safe catch:", err);
      return null;
    }
  };

  const handleEmbedAll = async () => {
    await handleEmbed('all');
  };

  const downloadPhotoshopScript = () => {
    const completedFiles = files.filter(f => f.status === 'completed' || f.status === 'saved');
    if (completedFiles.length === 0) {
      showNotification("No completed files found to generate Photoshop script.", 'info');
      return;
    }
    const scriptContent = generatePhotoshopScript(completedFiles);
    const blob = new Blob([scriptContent], { type: 'application/javascript;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Photoshop_AutoEmbed_Rename.jsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotification("Downloaded Photoshop_AutoEmbed_Rename.jsx! Run in Photoshop (File > Scripts > Browse)", 'success');
  };

  const downloadIllustratorScript = () => {
    const epsFiles = files.filter(f => (f.status === 'completed' || f.status === 'saved') && ['eps', 'ai', 'svg'].includes(f.fileType.toLowerCase()));
    if (epsFiles.length === 0) {
      showNotification("No completed EPS/vector files found to generate Illustrator script.", 'info');
      return;
    }
    const targetSize = Number(settings.freepikCompanionJpgSize) || 4000;
    const scriptContent = generateIllustratorScript(epsFiles, {
      companionImageSize: targetSize,
      generateCompanionJpg: false
    });
    const blob = new Blob([scriptContent], { type: 'application/javascript;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Illustrator_AutoEmbed_Rename.jsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotification(`Downloaded Illustrator_AutoEmbed_Rename.jsx! Run in Illustrator (File > Scripts > Other Script)`, 'success');
  };

  const handleDownloadZip = async () => {
    const candidateFiles = files.filter(f => f.status === 'completed' || f.status === 'saved' || (f.title && f.title.trim().length > 0) || (f.keywords && f.keywords.trim().length > 0));
    if (candidateFiles.length === 0) {
      showNotification("No files to bundle into ZIP. Please generate or enter metadata first.", 'info');
      return;
    }

    showNotification(`Packaging ${candidateFiles.length} renamed & embedded files into ZIP...`, 'info');
    const zip = new JSZip();

    for (const item of candidateFiles) {
      const file = fileObjects[item.id] || fileObjectsRef.current[item.id];
      if (!file) continue;

      const targetFilename = item.filename;

      try {
        const embeddedBlob = await prepareEmbeddedBlob(file, item);
        zip.file(targetFilename, embeddedBlob);
      } catch (e) {
        console.warn(`Error bundling ${targetFilename}:`, e);
        zip.file(targetFilename, file);
      }

      // Micro-yield to prevent browser hang on huge zip batches
      await new Promise(r => setTimeout(r, 10));
    }

    // Also include both Photoshop & Illustrator JSX scripts inside the ZIP bundle!
    const psScript = generatePhotoshopScript(candidateFiles);
    zip.file("Run_in_Adobe_Photoshop.jsx", psScript);

    const epsFiles = candidateFiles.filter(f => ['eps', 'ai', 'svg'].includes(f.fileType.toLowerCase()));
    if (epsFiles.length > 0) {
      const targetSize = Number(settings.freepikCompanionJpgSize) || 4000;
      const aiScript = generateIllustratorScript(epsFiles, {
        companionImageSize: targetSize,
        generateCompanionJpg: false
      });
      zip.file(`Run_in_Adobe_Illustrator.jsx`, aiScript);
    }

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SS_SMART_META_Renamed_5Star_Assets_${Date.now()}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotification("ZIP Bundle Downloaded with Renamed Files, 5 Stars, IPTC/EXIF/XMP & Adobe Scripts!", 'success');
  };

  const renameAllByTitle = async () => {
    settingsRef.current = { ...settingsRef.current, autoSyncFilenameWithTitle: true };
    const allFilesNow = filesRef.current.length > 0 ? filesRef.current : files;

    // 1. FIRST (before any other await!), ensure folder rename permission while user click gesture is 100% active!
    let activeDir = directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);
    activeDir = await ensureRenamePermissionOnClick(activeDir, allFilesNow, true);

    pushUndoSnapshot(`Bulk Rename ${mode.toUpperCase()} by Title`, allFilesNow);

    // 2. Immediately update UI filenames for all files that already have a title so the table updates in 0ms
    const usedNamesLower = new Set<string>();
    const desiredNameById: Record<string, string> = {};
    const fmtToUse = settingsRef.current.filenameFormat || 'exact_title';

    for (const f of allFilesNow) {
      const titleToUse = (f.title && f.title.trim()) ? f.title.trim() : '';
      if (!titleToUse) {
        usedNamesLower.add((f.filename || '').toLowerCase());
        continue;
      }
      let candidateName = sanitizeStockFilename(titleToUse, f.originalFilename || f.filename, f.fileType || 'jpg', fmtToUse);
      const extMatch = candidateName.match(/(\.[^/.]+)$/);
      const extPart = extMatch ? extMatch[1] : `.${f.fileType || 'jpg'}`;
      const stemPart = extMatch ? candidateName.slice(0, -extPart.length) : candidateName;
      let collisionIdx = 2;
      while (usedNamesLower.has(candidateName.toLowerCase())) {
        candidateName = `${stemPart} ${collisionIdx}${extPart}`;
        collisionIdx++;
      }
      usedNamesLower.add(candidateName.toLowerCase());
      desiredNameById[f.id] = candidateName;
    }

    const desiredIds = Object.keys(desiredNameById);
    if (desiredIds.length > 0) {
      const updatedImmediate = filesRef.current.map(f =>
        desiredNameById[f.id] ? { ...f, filename: desiredNameById[f.id] } : f
      );
      filesRef.current = updatedImmediate;
      setFiles(updatedImmediate);
    }

    // 3. Persist in-place rename and embedded metadata to disk for every titled file
    let count = 0;
    let inPlaceRenamed = 0;
    for (const f of filesRef.current) {
      const titleToUse = (f.title && f.title.trim()) ? f.title.trim() : '';
      const newName = desiredNameById[f.id];
      if (!titleToUse || !newName) continue;
      count++;
      const res = await saveMetadataToLocalFile(f.id, { filename: newName, title: titleToUse }, activeDir, false, true);
      if (res && res.renamedOnDisk) {
        inPlaceRenamed++;
      }
      await new Promise(r => setTimeout(r, 8));
    }

    if (inPlaceRenamed > 0) {
      showNotification(`🎉 ${inPlaceRenamed}টি ফাইলের নাম সরাসরি আপনার ফোল্ডারে রিনেম ও মেটাডাটা আপডেট সম্পন্ন হয়েছে!`, 'success');
    } else if (count > 0) {
      if (!promptOneClickDiskRenameIfPending(filesRef.current)) {
        showNotification(`✓ ${count}টি ফাইলের নাম টাইটেল অনুযায়ী রিনেম হয়েছে!`, 'success');
      }
    } else {
      showNotification("কোনো ফাইলের টাইটেল পাওয়া যায়নি। প্রথমে 'Start' ক্লিক করে টাইটেল তৈরি করুন।", 'info');
    }
  };

  const regenerateSingleFile = async (id: string, customFrameUrl?: string) => {
    const fileMetadata = files.find(f => f.id === id);
    if (!fileMetadata || fileMetadata.status === 'generating') return;

    pushUndoSnapshot(`Regenerate "${fileMetadata.filename}"`, filesRef.current);

    const providerToUse: keyof ApiConfig =
      activeKey?.provider === 'groq' || activeKey?.provider === 'mistral' || activeKey?.provider === 'zai' || activeKey?.provider === 'gemini'
        ? activeKey.provider
        : 'gemini';
    const providerDisplayNames: Record<keyof ApiConfig, string> = {
      gemini: 'Gemini',
      groq: 'Groq',
      mistral: 'Mistral',
      zai: 'Z.AI (Free GLM)'
    };
    const configuredKeysForProvider = (apiConfig?.[providerToUse] || []).filter((k: string) => k && k.trim() !== '');
    if (providerToUse !== 'gemini' && configuredKeysForProvider.length === 0) {
      showNotification(`⚠️ ${providerDisplayNames[providerToUse]}-এর কোনো API Key যুক্ত নেই! "Manage Keys" থেকে ${providerDisplayNames[providerToUse]} key দিন।`, 'error');
      setIsManageKeysOpen(true);
      return;
    }

    let actualFile = fileObjectsRef.current[id] || fileObjects[id];
    if (!actualFile && (fileMetadata.handle || fileHandlesRef.current[id])) {
      try {
        const h = fileMetadata.handle || fileHandlesRef.current[id];
        if (typeof h?.getFile === 'function') {
          const rawF = await h.getFile();
          actualFile = await detachFileToRam(rawF, h, (fileMetadata as any).parentDirHandle);
          fileObjectsRef.current[id] = actualFile;
        }
      } catch (hErr) {
        console.warn("Could not get file from handle:", hErr);
      }
    }
    if (!actualFile && (customFrameUrl || fileMetadata.previewUrl)) {
      try {
        const res = await fetch(customFrameUrl || fileMetadata.previewUrl!);
        const blob = await res.blob();
        if (blob && blob.size > 100) {
          actualFile = new File([blob], fileMetadata.filename, { type: blob.type || 'image/jpeg' });
          (actualFile as any).__detachedInRam = true;
          fileObjectsRef.current[id] = actualFile;
        }
      } catch (e) {
        console.warn("Could not reconstruct file from previewUrl:", e);
      }
    }
    if (!actualFile || actualFile.size < 10) {
      setFiles(prev => prev.map(f => f.id === id ? { 
        ...f, 
        status: 'error', 
        errorMessage: 'File content unavailable. Please re-select folder or file.' 
      } : f));
      showNotification(`⚠️ "${fileMetadata.filename}" ফাইলের কনটেন্ট লোড করা যায়নি। ফোল্ডারটি আবার সিলেক্ট করুন।`, 'error');
      return;
    }

    let activeDirForPerm = directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);
    activeDirForPerm = await ensureRenamePermissionOnClick(activeDirForPerm, [fileMetadata]);

    setFiles(prev => prev.map(f => f.id === id ? { ...f, status: 'generating', errorMessage: undefined } : f));

    try {
      const frameToAnalyze = customFrameUrl || fileMetadata.previewUrl;
      const result = await generateMetadata(actualFile, settings, apiConfig, providerToUse, frameToAnalyze);
      if (!result || !result.title || !String(result.title).trim()) {
        throw new Error("Could not generate valid metadata for this asset. Original file is kept 100% safe.");
      }

      result.title = enforceStockTitleWordLimits(
        result.title,
        settings?.minTitleWords || 7,
        settings?.maxTitleWords || 15,
        {
          filename: actualFile.name,
          isVector: ['eps', 'ai', 'svg'].includes((fileMetadata.fileType || '').toLowerCase()) || fileMetadata.fileType === 'vector',
          isVideo: ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes((fileMetadata.fileType || '').toLowerCase()) || fileMetadata.fileType === 'video',
          category: result.category,
          keywords: result.keywords
        }
      );
      const allowAutoRename = settingsRef.current.autoSyncFilenameWithTitle !== false;
      const newFilename = allowAutoRename
        ? sanitizeStockFilename(result.title, fileMetadata.originalFilename || fileMetadata.filename, fileMetadata.fileType || 'jpg', settingsRef.current.filenameFormat || 'exact_title')
        : (fileMetadata.originalFilename || fileMetadata.filename);

      if (fileMetadata.previewUrl && fileMetadata.previewUrl.startsWith('blob:')) {
        try { URL.revokeObjectURL(fileMetadata.previewUrl); } catch {}
      }
      revokeAllBlobUrlsForFile(id);

      const updatedMetadata: StockMetadata = { 
        ...fileMetadata, 
        ...result, 
        previewUrl: customFrameUrl || result.previewUrl || fileMetadata.previewUrl,
        originalFilename: fileMetadata.originalFilename || fileMetadata.filename,
        filename: newFilename,
        status: 'saved',
        errorMessage: undefined
      };

      // 1. Immediately apply all fields (title, keywords, description, category, rating, renamed filename)
      setFiles(prev => prev.map(f => f.id === id ? updatedMetadata : f));

      // 2. Auto-save in-place to local file handle or folder silently (which also updates fileObjectsRef in RAM)
      const activeDir = (fileMetadata as any).parentDirHandle || activeDirForPerm || directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);
      const saveRes = await saveMetadataToLocalFile(id, updatedMetadata, activeDir, false);
      if (allowAutoRename && saveRes && !saveRes.renamedOnDisk) {
        promptOneClickDiskRenameIfPending(filesRef.current);
      }
      showNotification(`✓ "${saveRes?.filename || updatedMetadata.filename}" মেটাডাটা সফলভাবে সংরক্ষিত হয়েছে!`, 'success');
    } catch (error: any) {
      console.error("Regenerate encountered error:", error);
      const errMsg = error?.message || "AI Vision analysis failed. Please click Retry.";
      setFiles(prev => prev.map(f => f.id === id ? { ...f, status: 'error', errorMessage: errMsg } : f));
      const fIndex = filesRef.current.findIndex(f => f.id === id);
      if (fIndex !== -1) {
        filesRef.current[fIndex] = { ...filesRef.current[fIndex], status: 'error', errorMessage: errMsg };
      }
      showNotification(`⚠️ "${fileMetadata.filename}" মেটাডাটা তৈরিতে সমস্যা হয়েছে। অনুগ্রহ করে Retry ক্লিক করুন।`, 'error');
    }
  };

  const handleCaptureVideoFrame = async (generateAi: boolean = false) => {
    if (!previewModalFile) return;
    const vidEl = previewVideoRef.current || (document.getElementById('active-preview-video') as HTMLVideoElement);
    if (!vidEl || !vidEl.videoWidth) {
      return;
    }

    try {
      const canvas = document.createElement('canvas');
      const maxDim = 1280;
      let w = vidEl.videoWidth;
      let h = vidEl.videoHeight;
      if (w > maxDim) {
        h = Math.round((h * maxDim) / w);
        w = maxDim;
      }
      canvas.width = Math.max(w, 100);
      canvas.height = Math.max(h, 60);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(vidEl, 0, 0, w, h);
      const frameDataUrl = canvas.toDataURL('image/jpeg', 0.9);

      // 1. Update previewUrl in state and ref immediately so table and modal show this frame
      updateFile(previewModalFile.id, { previewUrl: frameDataUrl });
      const targetF = filesRef.current.find(f => f.id === previewModalFile.id);
      if (targetF) targetF.previewUrl = frameDataUrl;

      if (!generateAi) {
        return;
      }

      // 2. Run AI generation using this exact visual frame!
      await regenerateSingleFile(previewModalFile.id, frameDataUrl);
    } catch (e) {
      console.warn("Video frame capture error:", e);
    }
  };

  const startGeneration = async (overrideMode?: 'all' | 'image' | 'vector' | 'video' | any) => {
    if (isGenerating) return;

    const isVector = (f: StockMetadata) => {
      const ext = (f.fileType || f.filename.split('.').pop() || '').toLowerCase();
      return ['eps', 'ai', 'svg'].includes(ext) || f.fileType === 'vector';
    };
    const isVideo = (f: StockMetadata) => {
      const ext = (f.fileType || f.filename.split('.').pop() || '').toLowerCase();
      return ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext) || f.fileType === 'video';
    };

    const effectiveMode = (typeof overrideMode === 'string' && ['all', 'image', 'vector', 'video'].includes(overrideMode))
      ? overrideMode
      : mode;

    const allCurrentFiles = filesRef.current.length > 0 ? filesRef.current : files;
    let targetFiles = allCurrentFiles.filter(f => {
      if (effectiveMode === 'all') return true;
      if (effectiveMode === 'vector') return isVector(f);
      if (effectiveMode === 'video') return isVideo(f);
      if (effectiveMode === 'image') return !isVector(f) && !isVideo(f);
      return true;
    });

    if (targetFiles.length === 0 && allCurrentFiles.length > 0) {
      targetFiles = [...allCurrentFiles];
    }
    
    let pendingFiles = targetFiles.filter(f => f.status === 'pending' || f.status === 'error' || f.status === 'generating' || f.status === 'retrying');
    
    // If no files are currently marked 'pending' or 'error', generate all target files directly
    if (pendingFiles.length === 0 && targetFiles.length > 0) {
      pendingFiles = [...targetFiles];
    }

    if (pendingFiles.length === 0) return;

    // Use existing connected folder handle if present and ensure readwrite + rename permissions during user click gesture
    let activeDir = directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);
    activeDir = await ensureRenamePermissionOnClick(activeDir, pendingFiles);

    pushUndoSnapshot(`Bulk Metadata Generation`, allCurrentFiles);

    const providerToUse: keyof ApiConfig =
      activeKey?.provider === 'groq' || activeKey?.provider === 'mistral' || activeKey?.provider === 'zai' || activeKey?.provider === 'gemini'
        ? activeKey.provider
        : 'gemini';
    const providerDisplayNames: Record<keyof ApiConfig, string> = {
      gemini: 'Gemini',
      groq: 'Groq',
      mistral: 'Mistral',
      zai: 'Z.AI (Free GLM)'
    };
    const configuredKeysForProvider = (apiConfig?.[providerToUse] || []).filter((k: string) => k && k.trim() !== '');
    if (providerToUse !== 'gemini' && configuredKeysForProvider.length === 0) {
      showNotification(`⚠️ ${providerDisplayNames[providerToUse]}-এর কোনো API Key যুক্ত নেই! "Manage Keys" থেকে ${providerDisplayNames[providerToUse]} key দিন।`, 'error');
      setIsManageKeysOpen(true);
      return;
    }

    setIsGenerating(true);
    stopRef.current = false;
    const abortCtrl = new AbortController();
    generationAbortControllerRef.current = abortCtrl;
    pendingQueueRef.current = [...pendingFiles];
    setProgress({ current: 0, total: pendingFiles.length });

    // Strict user-controlled parallel concurrency (1 to 10 workers, live-adjustable mid-batch)
    const getTargetConcurrency = () =>
      Math.max(1, Math.min(10, Math.round(Number(settingsRef.current?.concurrency) || 2)));
    const initialConcurrency = Math.min(getTargetConcurrency(), pendingFiles.length);
    const getInterRequestDelayMs = () => {
      const c = getTargetConcurrency();
      if (c >= 5) return 80;
      if (c >= 3) return 150;
      return 300;
    };

    showNotification(
      `🚀 ${providerDisplayNames[providerToUse]} দিয়ে একসাথে ${initialConcurrency}টি করে মেটাডাটা তৈরি শুরু হয়েছে (মোট ${pendingFiles.length}টি ফাইল)...`,
      'info'
    );

    let providerCooldownUntil = 0;
    let consecutiveTransientHits = 0;
    const completedIds = new Set<string>();
    const pendingBatchIdSet = new Set<string>(pendingFiles.map(f => f.id));

    let autoEmbeddedDiskCount = 0;
    let autoEmbeddedRenamedCount = 0;
    let autoEmbeddedProcessedCount = 0;
    let lastAutoEmbeddedFilename = '';

    const waitRespectingStop = async (ms: number) => {
      const end = Date.now() + ms;
      while (Date.now() < end && !stopRef.current && !abortCtrl.signal.aborted) {
        await new Promise(resolve => setTimeout(resolve, Math.min(250, Math.max(20, end - Date.now()))));
      }
    };

    const isPermanentAuthFailure = (msg: string) => {
      const lower = msg.toLowerCase();
      return (
        lower.includes('invalid or unauthorized api key') ||
        lower.includes('invalid api key') ||
        lower.includes('api key not valid') ||
        (lower.includes('no ') && lower.includes('api key configured'))
      );
    };

    const processSingleQueueItem = async (fileMetadata: StockMetadata, maxItemRetries: number, interItemDelayMs: number): Promise<boolean> => {
      // Check if file still exists in the list (wasn't deleted/cleared)
      if (!filesRef.current.some(f => f.id === fileMetadata.id)) {
        return true;
      }

      let actualFile = fileObjectsRef.current[fileMetadata.id] || fileObjects[fileMetadata.id];

      if (!actualFile && (fileMetadata.handle || fileHandlesRef.current[fileMetadata.id])) {
        try {
          const h = fileMetadata.handle || fileHandlesRef.current[fileMetadata.id];
          if (typeof h?.getFile === 'function') {
            const rawF = await h.getFile();
            actualFile = await detachFileToRam(rawF, h, (fileMetadata as any).parentDirHandle);
            fileObjectsRef.current[fileMetadata.id] = actualFile;
          }
        } catch (hErr) {
          console.warn("Could not get file from handle:", hErr);
        }
      }

      const currentActiveDir = (fileMetadata as any).parentDirHandle || directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);
      if ((!actualFile || actualFile.size === 0) && currentActiveDir) {
        try {
          const h = await currentActiveDir.getFileHandle((fileMetadata as any).currentDiskFilename || fileMetadata.originalFilename || fileMetadata.filename);
          if (h && typeof h.getFile === 'function') {
            const diskFile = await h.getFile();
            if (diskFile && diskFile.size > 0) {
              actualFile = await detachFileToRam(diskFile, h, currentActiveDir);
              fileObjectsRef.current[fileMetadata.id] = actualFile;
            }
          }
        } catch {}
      }

      if (!actualFile && fileMetadata.previewUrl) {
        try {
          const res = await fetch(fileMetadata.previewUrl);
          const blob = await res.blob();
          if (blob && blob.size > 100) {
            actualFile = new File([blob], fileMetadata.filename, { type: blob.type || 'image/jpeg' });
            (actualFile as any).__detachedInRam = true;
            fileObjectsRef.current[fileMetadata.id] = actualFile;
          }
        } catch (e) {
          console.warn("Could not reconstruct file from previewUrl:", e);
        }
      }

      // If actualFile is still missing, create a proxy file with filename and rely on previewUrl
      if (!actualFile) {
        actualFile = new File([], fileMetadata.filename, { type: 'image/jpeg' });
      }

      let retryCount = 0;

      while (retryCount <= maxItemRetries && !stopRef.current && !abortCtrl.signal.aborted) {
        try {
          if (stopRef.current || abortCtrl.signal.aborted || !filesRef.current.some(f => f.id === fileMetadata.id)) {
            return false;
          }

          // Honor shared global provider cooldown so workers NEVER hammer an overloaded or rate-limited endpoint
          const now = Date.now();
          if (providerCooldownUntil > now) {
            await waitRespectingStop(providerCooldownUntil - now);
          }
          if (stopRef.current || abortCtrl.signal.aborted) return false;

          setFiles(prev => prev.map(f => f.id === fileMetadata.id ? { ...f, status: retryCount > 0 ? 'retrying' : 'generating', errorMessage: undefined } : f));
          // Small 30ms yield to let browser paint status cleanly
          await new Promise(r => setTimeout(r, 30));

          const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error("Vision analysis timed out")), 95000)
          );

          // Pass full apiConfig containing all 5 key slots and cancellation signal
          const result = await Promise.race([
            generateMetadata(actualFile, settings, apiConfig, providerToUse, fileMetadata.previewUrl, abortCtrl.signal),
            timeoutPromise
          ]) as any;

          if (stopRef.current || abortCtrl.signal.aborted || !filesRef.current.some(f => f.id === fileMetadata.id)) {
            return false;
          }

          if (!result || !result.title || !String(result.title).trim()) {
            throw new Error("Invalid vision analysis result");
          }

          // Success -> reset transient streak smoothly
          consecutiveTransientHits = 0;

          result.title = enforceStockTitleWordLimits(
            result.title,
            settings?.minTitleWords || 7,
            settings?.maxTitleWords || 15,
            {
              filename: actualFile.name,
              isVector: isVector(fileMetadata),
              isVideo: isVideo(fileMetadata),
              category: result.category,
              keywords: result.keywords
            }
          );

          const allowAutoRename = settingsRef.current.autoSyncFilenameWithTitle !== false;
          let newFilename = fileMetadata.originalFilename || fileMetadata.filename;
          if (allowAutoRename) {
            newFilename = sanitizeStockFilename(result.title, fileMetadata.originalFilename || fileMetadata.filename, fileMetadata.fileType || 'jpg', settingsRef.current.filenameFormat || 'exact_title');
            const extMatch = newFilename.match(/(\.[^/.]+)$/);
            const extPart = extMatch ? extMatch[1] : `.${fileMetadata.fileType || 'jpg'}`;
            const stemPart = extMatch ? newFilename.slice(0, -extPart.length) : newFilename;
            let collisionIdx = 2;
            while (
              filesRef.current.some(
                other => other.id !== fileMetadata.id && (other.filename || '').toLowerCase() === newFilename.toLowerCase()
              )
            ) {
              newFilename = `${stemPart} ${collisionIdx}${extPart}`;
              collisionIdx++;
            }
          }

          // Strictly enforce comma-separated tags and unpack any run-on sentences without commas
          const activeKwStyle = settings?.keywordStyle || (settings?.singleWordKeywords ? 'single' : 'mixed');
          const sanitizedKwObj = sanitizeStockKeywords(
            result.keywords || '',
            result.title,
            settings?.maxKeywords || 50,
            settings?.singleWordKeywords,
            activeKwStyle
          );
          const cleanKw = sanitizedKwObj.keywords;

          // Revoke any old blob: previewUrl before overwriting with data: thumbnail so Windows NTFS is never locked!
          if (fileMetadata.previewUrl && fileMetadata.previewUrl.startsWith('blob:')) {
            try { URL.revokeObjectURL(fileMetadata.previewUrl); } catch {}
          }
          revokeAllBlobUrlsForFile(fileMetadata.id);

          const updatedMetadata = {
            ...fileMetadata,
            ...result,
            previewUrl: result.previewUrl || fileMetadata.previewUrl,
            keywords: cleanKw,
            originalFilename: fileMetadata.originalFilename || fileMetadata.filename,
            filename: newFilename,
            status: 'completed' as const,
            errorMessage: undefined
          };

          setFiles(prev => prev.map(f => (f.id === fileMetadata.id ? updatedMetadata : f)));

          // Synchronize filesRef.current immediately
          const fIndex = filesRef.current.findIndex(f => f.id === fileMetadata.id);
          if (fIndex !== -1) {
            filesRef.current[fIndex] = updatedMetadata;
          }

          // Auto Embed & in-place disk write immediately when Auto Embed is enabled OR direct disk handle is connected
          const currentDir = (fileMetadata as any).parentDirHandle || (actualFile as any)?.parentDirHandle || activeDir || directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);
          const hasDirectDiskHandle = Boolean(currentDir || fileMetadata.handle || fileHandlesRef.current[fileMetadata.id]);
          if (genOptionsRef.current.autoEmbed || hasDirectDiskHandle) {
            try {
              const saveRes = await saveMetadataToLocalFile(fileMetadata.id, updatedMetadata, currentDir, false);
              if (saveRes) {
                autoEmbeddedProcessedCount++;
                lastAutoEmbeddedFilename = saveRes.filename || updatedMetadata.filename;
                if (saveRes.writtenInPlace) autoEmbeddedDiskCount++;
                if (saveRes.renamedOnDisk) autoEmbeddedRenamedCount++;
              }
            } catch (saveErr) {
              console.warn("Embed metadata save error:", saveErr);
            }
          }

          if (!completedIds.has(fileMetadata.id)) {
            completedIds.add(fileMetadata.id);
            setProgress(prev => ({ ...prev, current: completedIds.size }));
          }

          // Respectful pacing delay between files to stay cleanly inside provider rate limits
          await waitRespectingStop(interItemDelayMs);
          return true;
        } catch (error: any) {
          if (stopRef.current || abortCtrl.signal.aborted || !filesRef.current.some(f => f.id === fileMetadata.id)) {
            return false;
          }
          const errStr = String(error?.message || error || '');
          const errLower = errStr.toLowerCase();
          const isPermanentAuth = isPermanentAuthFailure(errStr);
          const isRateLimit =
            errLower.includes('429') ||
            errLower.includes('rate') ||
            errLower.includes('limit') ||
            errLower.includes('quota') ||
            errLower.includes('resource_exhausted') ||
            errLower.includes('overloaded') ||
            errLower.includes('temporarily') ||
            errLower.includes('busy');

          if (!isPermanentAuth && retryCount < maxItemRetries && !stopRef.current && !abortCtrl.signal.aborted) {
            retryCount++;
            consecutiveTransientHits = Math.min(6, consecutiveTransientHits + 1);
            const backoffSchedule = isRateLimit
              ? [2200, 4500, 7500, 11000, 15000, 18000]
              : [1500, 3000, 5500, 8500, 12000, 15000];
            const baseWait = backoffSchedule[Math.min(retryCount - 1, backoffSchedule.length - 1)];
            const jitter = Math.floor(Math.random() * 600);
            const waitMs = baseWait + jitter;
            // Apply a brief shared cooldown ONLY on explicit rate-limit so parallel workers stay fast
            if (isRateLimit) {
              providerCooldownUntil = Math.max(providerCooldownUntil, Date.now() + Math.min(waitMs, 3500));
            }

            setFiles(prev => prev.map(f => f.id === fileMetadata.id ? { ...f, status: 'retrying', errorMessage: undefined } : f));
            await waitRespectingStop(waitMs);
            continue;
          }

          console.warn(`[Batch Engine] Vision AI failed after retries for ${fileMetadata.filename}:`, errStr);
          const errorUpdated: StockMetadata = {
            ...fileMetadata,
            status: 'error',
            errorMessage: errStr || 'AI Vision analysis failed. Click Retry.'
          };
          setFiles(prev => prev.map(f => (f.id === fileMetadata.id ? errorUpdated : f)));
          const fIndex = filesRef.current.findIndex(f => f.id === fileMetadata.id);
          if (fIndex !== -1) {
            filesRef.current[fIndex] = errorUpdated;
          }
          return false;
        }
      }
      return false;
    };

    const processNext = async (workerIdx: number) => {
      while (!stopRef.current && !abortCtrl.signal.aborted && pendingQueueRef.current.length > 0) {
        // Respect user pause AND live concurrency slider/selector (1 to 10 parallel workers)
        while (
          !stopRef.current &&
          !abortCtrl.signal.aborted &&
          pendingQueueRef.current.length > 0 &&
          (isPausedRef.current || workerIdx >= getTargetConcurrency())
        ) {
          await new Promise(resolve => setTimeout(resolve, 250));
        }
        if (stopRef.current || abortCtrl.signal.aborted) break;

        const fileMetadata = pendingQueueRef.current.shift();
        if (!fileMetadata) break;

        await processSingleQueueItem(fileMetadata, 5, getInterRequestDelayMs());
      }
    };

    try {
      // Spawn a live-gated pool of up to 10 workers so changing concurrency (1-10) takes effect immediately
      const maxWorkerPool = Math.min(10, pendingFiles.length);
      const workers = Array.from({ length: maxWorkerPool }, (_, i) => {
        if (i > 0 && i < initialConcurrency) {
          return new Promise(resolve => setTimeout(resolve, i * 90)).then(() => processNext(i));
        }
        return processNext(i);
      });
      await Promise.all(workers);

      // ZERO-ERROR AUTO-RECOVERY SWEEP:
      // If any file still failed during Pass 1 due to transient rate-limit / NetworkError spikes,
      // wait briefly for the provider window to cool down and automatically retry ONLY those failed files serially (up to 2 sweeps)!
      for (let sweep = 1; sweep <= 2; sweep++) {
        if (stopRef.current || abortCtrl.signal.aborted) break;
        const failedRecoveryList = filesRef.current.filter(
          f => pendingBatchIdSet.has(f.id) && f.status === 'error' && !isPermanentAuthFailure(f.errorMessage || '')
        );
        if (failedRecoveryList.length === 0) break;

        showNotification(
          `🔄 ${failedRecoveryList.length}টি ফাইলে অস্থায়ী নেটওয়ার্ক/রেট-লিমিট এসেছিল—অটোমেটিক রিকভারি চলছে (০ এরর মোড)...`,
          'info'
        );
        // Calm 4.5s cooldown before recovery pass so rate-limit bucket refills cleanly
        await waitRespectingStop(4500 * sweep);
        if (stopRef.current || abortCtrl.signal.aborted) break;

        for (const failedItem of failedRecoveryList) {
          if (stopRef.current || abortCtrl.signal.aborted) break;
          while (isPausedRef.current && !stopRef.current && !abortCtrl.signal.aborted) {
            await new Promise(resolve => setTimeout(resolve, 400));
          }
          if (stopRef.current || abortCtrl.signal.aborted) break;
          await processSingleQueueItem(failedItem, 4, 1500);
        }
      }
    } catch (err) {
      console.error("Batch processing error:", err);
    } finally {
      setIsGenerating(false);
      setIsPaused(false);
      generationAbortControllerRef.current = null;
      pendingQueueRef.current = [];
      setFiles(prev => prev.map(f => (f.status === 'generating' || f.status === 'retrying') ? { ...f, status: 'pending' } : f));
      filesRef.current = filesRef.current.map(f => (f.status === 'generating' || f.status === 'retrying') ? { ...f, status: 'pending' } : f);
    }

    if (stopRef.current || abortCtrl.signal.aborted) {
      // Stopped or cleared by user - cleanly exit without success banner
      return;
    }

    const finalFiles = filesRef.current;
    const newHistoryItem: HistoryItem = {
      id: Math.random().toString(36).substr(2, 9),
      timestamp: Date.now(),
      files: [...finalFiles]
    };
    setHistory(prev => [newHistoryItem, ...prev].slice(0, 50));

    // Only show quick auto-dismissing confirmation popup when files were actually written to disk in-place.
    // Never interrupt the user with the 3-button popup when no disk handle was connected yet.
    if (genOptionsRef.current.autoEmbed && autoEmbeddedDiskCount > 0) {
      setEmbedPopup({
        isOpen: true,
        type: effectiveMode === 'vector' ? 'eps' : (effectiveMode === 'video' ? 'video' : (effectiveMode === 'image' ? 'image' : 'all')),
        total: autoEmbeddedProcessedCount,
        current: autoEmbeddedProcessedCount,
        currentFilename: lastAutoEmbeddedFilename || finalFiles[0]?.filename || '',
        status: 'completed',
        inPlaceCount: autoEmbeddedDiskCount,
        renamedDiskCount: autoEmbeddedRenamedCount,
        message: `Auto-Embedded metadata & renamed ${autoEmbeddedDiskCount} file(s) directly inside original folder on disk!`
      });
      setTimeout(() => {
        setEmbedPopup(prev => (prev.status === 'completed' ? { ...prev, isOpen: false } : prev));
      }, 2400);
    }

    const remainingErrors = finalFiles.filter(f => pendingBatchIdSet.has(f.id) && f.status === 'error').length;
    if (remainingErrors === 0) {
      if (!promptOneClickDiskRenameIfPending(finalFiles)) {
        showNotification(`✓ ১০০% সফল! সব ${pendingFiles.length}টি ফাইলের মেটাডাটা ০ এররে তৈরি সম্পন্ন হয়েছে!`, "success");
      }
    } else {
      showNotification(`⚠️ ${pendingFiles.length - remainingErrors}টি ফাইল সফল হয়েছে, ${remainingErrors}টি ফাইলে API কী বা সার্ভার সমস্যা ছিল।`, "error");
    }
  };

  const handleTestConnection = async (provider: keyof ApiConfig, index: number): Promise<{ success: boolean; message?: string }> => {
    const rawKey = apiConfig[provider]?.[index] || '';
    const cleanKey = rawKey.trim().replace(/^["']|["']$/g, '');
    
    setApiStatus(prev => ({ ...prev, [`${provider}-${index}`]: 'testing' }));
    const result = await testApiConnection(provider, cleanKey);
    
    if (result.success === false) {
      setApiStatus(prev => ({ ...prev, [`${provider}-${index}`]: 'failed' }));
      showNotification(result.message || `Invalid ${provider.toUpperCase()} API key in Slot #${index + 1}.`, 'error');
    } else {
      setApiStatus(prev => ({ ...prev, [`${provider}-${index}`]: 'connected' }));
      showNotification(result.message || `✓ ${provider.toUpperCase()} Slot #${index + 1} Connected! Key is active in 5-key pool.`, 'success');
    }
    return result;
  };

  const getCleanKeywordsList = (raw: string, max: number = 49) => {
    const cleaned = (raw || '')
      .split(',')
      .map(k => k.trim())
      .filter(k => k && k.length > 1 && !['universal', 'marketplace', 'commercial', 'concept'].includes(k.toLowerCase()));
    const unique = Array.from(new Set(cleaned));
    return unique.slice(0, max).join(',');
  };

  const handleExport = (format: string, exportAll: boolean = false) => {
    const isVector = (f: StockMetadata) => {
      const nameExt = (f.filename || f.originalFilename || '').split('.').pop()?.toLowerCase() || '';
      const typeExt = (f.fileType || '').toLowerCase();
      return ['eps', 'ai', 'svg'].includes(nameExt) || ['eps', 'ai', 'svg', 'vector'].includes(typeExt);
    };
    const isVideo = (f: StockMetadata) => {
      const nameExt = (f.filename || f.originalFilename || '').split('.').pop()?.toLowerCase() || '';
      const typeExt = (f.fileType || '').toLowerCase();
      return ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(nameExt) || ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv', 'video', 'footage'].includes(typeExt);
    };
    const isPsd = (f: StockMetadata) => {
      const nameExt = (f.filename || f.originalFilename || '').split('.').pop()?.toLowerCase() || '';
      const typeExt = (f.fileType || '').toLowerCase();
      return ['psd', 'psb'].includes(nameExt) || ['psd', 'psb'].includes(typeExt);
    };
    // Freepik & All-Files CSVs always apply universally to ALL loaded file types (photo, vector, PSD, video)
    const modeScopedFiles = (format === 'freepik' || format === 'all_files' || format === 'master_all' || exportAll || mode === 'all')
      ? files
      : files.filter(f => {
          if (mode === 'vector') return isVector(f);
          if (mode === 'video') return isVideo(f);
          return !isVector(f) && !isVideo(f);
        });

    let targetFiles: StockMetadata[] = [];
    if (exportAll || format === 'all_files' || format === 'master_all') {
      targetFiles = modeScopedFiles;
    } else {
      targetFiles = modeScopedFiles.filter(f => f.status === 'completed' || f.status === 'saved' || f.title || f.keywords);
      if (targetFiles.length === 0) {
        targetFiles = modeScopedFiles; // fallback to all scoped files
      }
    }

    if (targetFiles.length === 0) {
      showNotification(`No ${mode.toUpperCase()} files to export! Please add ${mode} assets to the workspace first.`, 'info');
      return;
    }

    let content = '';
    let mimeType = 'text/csv;charset=utf-8;';
    let extension = 'csv';
    let filenamePrefix = format;

    if (format === 'json') {
      content = JSON.stringify(targetFiles, null, 2);
      mimeType = 'application/json;charset=utf-8;';
      extension = 'json';
    } else if (format === 'txt') {
      content = targetFiles.map(f => 
        `FILE: ${f.filename}\nTITLE: ${f.title}\nDESC: ${f.description}\nKEYWORDS: ${f.keywords}\n\n`
      ).join('---\n');
      mimeType = 'text/plain;charset=utf-8;';
      extension = 'txt';
    } else {
      // Standard Stock Agency CSV Specifications
      let data: any[] = [];
      filenamePrefix = `${format}_metadata`;

      switch (format) {
        case 'all_files':
        case 'master_all':
          // Comprehensive All Files Master CSV with all fields
          filenamePrefix = 'all_files_metadata';
          data = targetFiles.map(f => {
            const cleanKws = getCleanKeywordsList(f.keywords || '', 50);
            return {
              'Filename': f.filename,
              'Original Filename': f.originalFilename || f.filename,
              'Title': f.title || '',
              'Description': f.description || '',
              'Tags': cleanKws,
              'Keywords': cleanKws,
              'Category': f.category || 'Technology',
              'Rating': f.rating || 5,
              'File Type': (f.fileType || '').toUpperCase(),
              'Status': f.status || 'pending'
            };
          });
          break;

        case 'adobe':
          // Adobe Stock official contributor template (Strict max 49 keywords)
          // Headers: Filename, Title, Keywords, Category
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': (f.title || f.filename.replace(/\.[^/.]+$/, "")).slice(0, 200),
            'Keywords': getCleanKeywordsList(f.keywords || '', 49),
            'Category': f.category || 'Technology'
          }));
          break;

        case 'shutterstock_footage':
        case 'shutterstock':
          // Shutterstock official contributor templates (Footage & Image)
          filenamePrefix = format === 'shutterstock_footage' ? 'Shutterstock_Footage_Metadata' : 'shutterstock_metadata';
          const ssRows: any[] = [];
          for (const f of targetFiles) {
            const ext = (f.fileType || f.filename.split('.').pop() || '').toLowerCase();
            const isVid = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext) || f.fileType === 'video';
            const cat = mapToShutterstockCategory(f.category, f.keywords, isVid);
            
            // Clean description: Shutterstock requires min 5 words, max 200 chars
            let desc = (f.description || f.title || f.filename.replace(/\.[^/.]+$/, "").replace(/[-_]+/g, " ")).trim().replace(/[<>{}\r\n]/g, ' ');
            let descWords = desc.split(/\s+/).filter(Boolean);
            if (descWords.length < 5) {
              desc = `${desc} high quality stock footage clip`.trim();
            }
            if (desc.length > 195) {
              desc = desc.slice(0, 195).trim();
            }

            // Clean keywords: Shutterstock requires min 7, max 50 keywords
            let kwList = getCleanKeywordsList(f.keywords || '', 50);
            let kwArr = kwList.split(',').map(k => k.trim()).filter(Boolean);
            if (kwArr.length < 7) {
              const filler = isVid 
                ? ['footage', 'video', 'cinematic', 'b-roll', 'motion', 'clip', 'scene'] 
                : ['photo', 'image', 'commercial', 'asset', 'detail', 'concept', 'view'];
              for (const tag of filler) {
                if (kwArr.length >= 7) break;
                if (!kwArr.includes(tag)) kwArr.push(tag);
              }
              kwList = kwArr.join(',');
            }

            const isFootage = isVid || format === 'shutterstock_footage';
            const isVector = ['eps', 'ai', 'svg'].includes(ext) || f.fileType === 'vector';
            const primaryItem = {
              'Filename': f.filename,
              'Description': desc,
              'Keywords': kwList,
              'Categories': cat,
              'Illustration': isFootage ? 'no' : (isVector ? 'yes' : 'no'),
              'Mature Content': 'no',
              'Editorial': 'no'
            };
            ssRows.push(primaryItem);

            // Also match original and disk filenames if different so Shutterstock matches 100% either way!
            const altFilenames = [
              f.initialDiskFilename,
              f.currentDiskFilename,
              f.originalFilename
            ].filter((name): name is string => Boolean(name && name.trim().toLowerCase() !== f.filename.trim().toLowerCase()));
            
            const seenAlts = new Set<string>();
            for (const altFn of altFilenames) {
              const lower = altFn.trim().toLowerCase();
              if (seenAlts.has(lower)) continue;
              seenAlts.add(lower);
              ssRows.push({
                'Filename': altFn,
                'Description': desc,
                'Keywords': kwList,
                'Categories': cat,
                'Illustration': isFootage ? 'no' : (isVector ? 'yes' : 'no'),
                'Mature Content': 'no',
                'Editorial': 'no'
              });
            }
          }
          data = ssRows;
          break;

        case 'getty':
          // Getty Images / iStock ESP contributor template
          // Headers: file_name, title, description, keywords
          data = targetFiles.map(f => ({
            'file_name': f.filename,
            'title': f.title || '',
            'description': f.description || f.title || '',
            'keywords': getCleanKeywordsList(f.keywords || '', 50)
          }));
          break;

        case 'freepik': {
          // Strict Freepik Contributor CSV template for ALL asset types (Photo, Vector, PSD, Video):
          // - Exact 3-column lowercase header: filename,title,tags
          // - Pure UTF-8 without BOM, LF (\n) line endings (zero warnings on Freepik Import)
          // - Title strictly 5-100 chars, Tags strictly 5-50 clean comma-separated terms
          const freepikRows: Record<string, string>[] = [];
          const seenFpNames = new Set<string>();

          const trimFpTitle = (raw: string, fallbackName: string) => {
            let clean = String(raw || '')
              .replace(/[\r\n\t;]+/g, ' ')
              .replace(/["`]+/g, '')
              .replace(/\s+/g, ' ')
              .trim();
            if (clean.length < 5) {
              clean = fallbackName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
            }
            if (clean.length < 5) clean = `${clean} stock asset`.trim();
            if (clean.length <= 100) return clean;
            const cut = clean.slice(0, 100);
            const sp = cut.lastIndexOf(' ');
            return (sp >= 50 ? cut.slice(0, sp) : cut).replace(/[,;:\-–—]+$/, '').trim();
          };

          const sanitizeFreepikTags = (
            rawKeywords: string,
            fallbackTitle: string,
            assetKind: 'vector' | 'video' | 'psd' | 'photo'
          ): string => {
            const stopWords = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'your', 'about', 'universal', 'marketplace', 'commercial', 'concept']);
            const seenLower = new Set<string>();
            const tags: string[] = [];

            const pushTag = (candidate: string) => {
              const cleaned = candidate
                .replace(/["'`#;:|/\\]+/g, ' ')
                .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .toLowerCase();
              if (!cleaned || cleaned.length < 2 || cleaned.length > 50) return;
              if (stopWords.has(cleaned)) return;
              if (seenLower.has(cleaned)) return;
              seenLower.add(cleaned);
              tags.push(cleaned);
            };

            String(rawKeywords || '')
              .split(/[,;\r\n|]+/)
              .forEach(pushTag);

            // Freepik requires between 5 and 50 keywords; supplement from title if fewer than 5
            if (tags.length < 5) {
              fallbackTitle.split(/\s+/).forEach(w => {
                if (tags.length < 10) pushTag(w);
              });
            }
            if (tags.length < 5) {
              const defaults =
                assetKind === 'vector'
                  ? ['vector', 'illustration', 'graphic', 'design', 'icon', 'isolated', 'symbol']
                  : assetKind === 'video'
                    ? ['video', 'footage', 'motion', 'clip', 'cinematic', 'scene', 'background']
                    : assetKind === 'psd'
                      ? ['psd', 'template', 'mockup', 'editable', 'layered', 'design', 'graphic']
                      : ['photo', 'image', 'photography', 'background', 'modern', 'creative', 'visual'];
              for (const d of defaults) {
                if (tags.length >= 5) break;
                pushTag(d);
              }
            }

            return tags.slice(0, 50).join(', ');
          };

          for (const f of targetFiles) {
            const fpTitle = trimFpTitle(f.title || '', f.filename || f.originalFilename || 'design');
            const assetKind: 'vector' | 'video' | 'psd' | 'photo' = isVector(f)
              ? 'vector'
              : isVideo(f)
                ? 'video'
                : isPsd(f)
                  ? 'psd'
                  : 'photo';
            const fpTags = sanitizeFreepikTags(f.keywords || '', fpTitle, assetKind);
            const rawNames = [
              (f as any).currentDiskFilename,
              f.filename,
              f.originalFilename,
              (f as any).initialDiskFilename
            ].filter((n): n is string => Boolean(n && String(n).trim()));

            for (const fn of rawNames) {
              const cleanFn = String(fn).replace(/["'\r\n]/g, '').trim();
              if (!cleanFn) continue;
              const key = cleanFn.toLowerCase();
              if (seenFpNames.has(key)) continue;
              seenFpNames.add(key);
              freepikRows.push({
                'filename': cleanFn,
                'title': fpTitle,
                'tags': fpTags
              });
            }
          }
          data = freepikRows;
          break;
        }

        case 'vecteezy':
          // Vecteezy Contributor CSV template
          // Headers: Filename, Title, Description, Keywords
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Description': f.description || f.title || '',
            'Keywords': getCleanKeywordsList(f.keywords || '', 50)
          }));
          break;

        case 'alamy':
          // Alamy Contributor template
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Caption': f.description || f.title || '',
            'Tags': getCleanKeywordsList(f.keywords || '', 50)
          }));
          break;

        case 'pond5':
          // Pond5 Contributor template
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Description': f.description || '',
            'Keywords': getCleanKeywordsList(f.keywords || '', 50),
            'Category': f.category || 'Technology'
          }));
          break;

        case 'envato':
          // Envato Elements & GraphicRiver template
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Description': f.description || '',
            'Tags': getCleanKeywordsList(f.keywords || '', 50),
            'Category': f.category || 'Graphics'
          }));
          break;

        case 'depositphotos':
          // Depositphotos Contributor template
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Description': f.description || '',
            'Keywords': getCleanKeywordsList(f.keywords || '', 50),
            'Category': f.category || 'Technology'
          }));
          break;

        case '123rf':
          // 123RF Contributor template
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Description': f.description || '',
            'Keywords': getCleanKeywordsList(f.keywords || '', 50)
          }));
          break;

        case 'canva':
          // Canva Contributor template
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Tags': getCleanKeywordsList(f.keywords || '', 50),
            'Category': f.category || 'Graphics'
          }));
          break;

        case 'motionelements':
          // Motion Elements template
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Description': f.description || '',
            'Keywords': (f.keywords || '')
              .split(',')
              .map(k => k.trim())
              .filter(Boolean)
              .join(','),
            'Category': f.category || 'Video'
          }));
          break;

        case 'creativemarket':
          // Creative Market template
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Description': f.description || '',
            'Tags': (f.keywords || '')
              .split(',')
              .map(k => k.trim())
              .filter(Boolean)
              .join(','),
            'Category': f.category || 'Graphics'
          }));
          break;

        case 'dreamstime':
          // Dreamstime Contributor template
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Description': f.description || '',
            'Keywords': (f.keywords || '')
              .split(',')
              .map(k => k.trim())
              .filter(Boolean)
              .join(','),
            'Category': f.category || 'Technology'
          }));
          break;

        case 'csv':
        default:
          // Complete Standard Multi-Platform CSV
          data = targetFiles.map(f => ({
            'Filename': f.filename,
            'Title': f.title || '',
            'Description': f.description || '',
            'Keywords': (f.keywords || '')
              .split(',')
              .map(k => k.trim())
              .filter(Boolean)
              .join(','),
            'Category': f.category || 'Technology',
            'Rating': f.rating || 5
          }));
          break;
      }

      const isShutterstockExport = format === 'shutterstock' || format === 'shutterstock_footage';
      if (isShutterstockExport) {
        // Strict Shutterstock Contributor CSV specification:
        // 1. Unquoted header line: Filename,Description,Keywords,Categories,Illustration,Mature Content,Editorial
        // 2. Pure UTF-8 WITHOUT Byte Order Mark (BOM) — Shutterstock's backend parser fails on \uFEFF!
        // 3. Filename MUST NOT have quotes around it (quotes cause string mismatch on Shutterstock's server)
        const headerLine = 'Filename,Description,Keywords,Categories,Illustration,Mature Content,Editorial';

        const lines: string[] = [headerLine];
        const seenFilenames = new Set<string>();

        for (const item of data) {
          const fn = String(item.Filename || '').trim();
          const cleanFn = fn.replace(/["'\r\n]/g, '').trim();
          if (!cleanFn || seenFilenames.has(cleanFn.toLowerCase())) continue;
          seenFilenames.add(cleanFn.toLowerCase());

          // Clean description - escape internal quotes with double quotes
          const rawDesc = String(item.Description || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
          const desc = `"${rawDesc.replace(/"/g, '""')}"`;

          // Clean keywords - comma-separated, wrapped in quotes
          const rawKw = String(item.Keywords || '').replace(/[\r\n]+/g, ' ').trim();
          const kw = `"${rawKw.replace(/"/g, '""')}"`;

          // Clean category - official single category name (no quotes needed unless comma)
          const cat = String(item.Categories || 'Backgrounds/Textures').trim();

          const ed = item.Editorial === 'yes' ? 'yes' : 'no';
          const mature = item['Mature Content'] === 'yes' ? 'yes' : 'no';
          const ill = item.Illustration === 'yes' ? 'yes' : 'no';
          const safeFn = (cleanFn.includes(',') || cleanFn.includes('"')) ? `"${cleanFn.replace(/"/g, '""')}"` : cleanFn;
          const safeCat = (cat.includes(',') || cat.includes('"')) ? `"${cat.replace(/"/g, '""')}"` : cat;

          lines.push(`${safeFn},${desc},${kw},${safeCat},${ill},${mature},${ed}`);
        }
        content = lines.join('\n');
      } else if (format === 'freepik') {
        // Strict Freepik Contributor CSV serializer:
        // - Exact 3-column header: filename,title,tags (zero BOM, pure LF \n, no extra 'keywords' warning)
        // - Filename unquoted unless comma/quote present; tags always RFC-4180 double-quoted
        const fpLines: string[] = ['filename,title,tags'];
        const csvQuoteIfNeeded = (val: string) =>
          (val.includes(',') || val.includes('"') || val.includes('\n') || val.includes('\r'))
            ? `"${val.replace(/"/g, '""')}"`
            : val;

        for (const item of data) {
          const fn = String(item.filename || '').replace(/[\r\n]+/g, '').trim();
          if (!fn) continue;
          const title = String(item.title || '').replace(/[\r\n]+/g, ' ').trim();
          const tags = String(item.tags || '').replace(/[\r\n]+/g, ' ').trim();
          const quotedTags = `"${tags.replace(/"/g, '""')}"`;
          fpLines.push(`${csvQuoteIfNeeded(fn)},${csvQuoteIfNeeded(title)},${quotedTags}`);
        }
        content = fpLines.join('\n');
      } else {
        // Papa.unparse with smart quoting for other platforms (LF newlines for clean web CSV parsing)
        content = Papa.unparse(data, {
          quotes: (val) => typeof val === 'string' && (val.includes(',') || val.includes('"') || val.includes('\n') || val.includes('\r')),
          quoteChar: '"',
          escapeChar: '"',
          delimiter: ",",
          header: true,
          newline: "\n"
        });
      }
    }

    // Pure UTF-8 WITHOUT Byte Order Mark (BOM) — Freepik, Shutterstock, Adobe Stock & all stock CSV importers
    // fail with "Missing columns: filename" if \uFEFF is prepended to column 1!
    const blobContent = content;
    const blob = new Blob([blobContent], { type: mimeType });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `${filenamePrefix}_${Date.now()}.${extension}`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showNotification(`Exported ${targetFiles.length} records in standard ${format.toUpperCase()} format!`, 'success');
  };

  const handleEmbed = async (type: 'image' | 'video' | 'eps' | 'all', targetSingleId?: string) => {
    const filterByType = (list: StockMetadata[]) => {
      if (targetSingleId) return list.filter(f => f.id === targetSingleId);
      return list.filter(f => {
        const nameExt = (f.filename || f.originalFilename || '').split('.').pop()?.toLowerCase() || '';
        const typeExt = (f.fileType || '').toLowerCase();
        const isVec = ['eps', 'ai', 'svg'].includes(nameExt) || ['eps', 'ai', 'svg', 'vector'].includes(typeExt);
        const isVid = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(nameExt) || ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv', 'video', 'footage'].includes(typeExt);
        const isImg = !isVec && !isVid;
        if (type === 'image') return isImg;
        if (type === 'video') return isVid;
        if (type === 'eps') return isVec;
        return true;
      });
    };

    let sourceFiles = (filesRef.current && filesRef.current.length > 0) ? filesRef.current : files;
    let candidateFiles = filterByType(sourceFiles);

    if (candidateFiles.length === 0) {
      const typeLabel = type === 'image' ? 'Image (JPG, PNG, WebP)' : type === 'eps' ? 'Vector (EPS, AI, SVG)' : type === 'video' ? 'Video (MP4, MOV)' : 'files';
      showNotification(`কোনো ${typeLabel} ফাইল পাওয়া যায়নি। মেটাডাটা এম্বেড করতে ফাইল যুক্ত করুন।`, 'info');
      return;
    }

    const getAnyFileHandle = (list: StockMetadata[]) => {
      for (const f of list) {
        const h = f.handle || fileHandlesRef.current[f.id] || (fileObjectsRef.current[f.id] as any)?.handle;
        if (h) return h;
      }
      return null;
    };
    const getAnyParentDir = (list: StockMetadata[]) => {
      for (const f of list) {
        const d = (f as any).parentDirHandle || (fileObjectsRef.current[f.id] as any)?.parentDirHandle;
        if (d) return d;
      }
      return null;
    };

    let activeDir = directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null) || getAnyParentDir(candidateFiles);
    let anyFileHandle = getAnyFileHandle(candidateFiles);

    // CRITICAL: Run ensureRenamePermissionOnClick BEFORE any async IndexedDB lookup so that if showDirectoryPicker
    // is needed for a SELECT FILE handle, Chrome's transient user gesture is 100% active on the first await!
    if (activeDir || anyFileHandle) {
      activeDir = await ensureRenamePermissionOnClick(activeDir, candidateFiles);
    }

    // Also check IndexedDB for previously connected folder handles if activeDir is still missing
    if (!activeDir && !isInIframeSafe()) {
      const persistedDir = await loadDirHandleFromIdb();
      const allCandidateDirs = Array.from(new Set([persistedDir, ...grantedDirHandlesRef.current].filter(Boolean)));
      for (const pDir of allCandidateDirs) {
        try {
          const qp = typeof pDir.queryPermission === 'function'
            ? await pDir.queryPermission({ mode: 'readwrite' })
            : 'granted';
          let ok = qp === 'granted';
          if (!ok && typeof pDir.requestPermission === 'function') {
            ok = (await pDir.requestPermission({ mode: 'readwrite' })) === 'granted';
          }
          if (ok) {
            const checkMatchInDir = async (dirCursor: any, namesSet: Set<string>, depth: number): Promise<boolean> => {
              if (depth > 2) return false;
              for (const nm of namesSet) {
                try {
                  const fh = await dirCursor.getFileHandle(nm);
                  if (fh) return true;
                } catch {}
              }
              if (typeof dirCursor.values === 'function') {
                const subDirs: any[] = [];
                try {
                  for await (const entry of dirCursor.values()) {
                    if (entry.kind === 'file') {
                      if (namesSet.has((entry.name || '').toLowerCase())) return true;
                    } else if (entry.kind === 'directory' && depth < 2 && !(entry.name || '').startsWith('.')) {
                      subDirs.push(entry);
                    }
                  }
                } catch {}
                for (const sd of subDirs) {
                  if (await checkMatchInDir(sd, namesSet, depth + 1)) return true;
                }
              }
              return false;
            };

            const candidateNamesSet = new Set<string>();
            for (const cf of candidateFiles.slice(0, 8)) {
              const tryNames = [
                cf.handle?.name,
                cf.originalFilename,
                (cf as any).initialDiskFilename,
                (cf as any).currentDiskFilename,
                cf.filename
              ].filter(Boolean) as string[];
              for (const nm of tryNames) {
                candidateNamesSet.add(nm);
                candidateNamesSet.add(nm.toLowerCase());
              }
            }

            const foundMatchInPersisted = candidateNamesSet.size > 0 && (await checkMatchInDir(pDir, candidateNamesSet, 0));
            if (foundMatchInPersisted) {
              activeDir = pDir;
              directoryHandleRef.current = pDir;
              (window as any).__ss_active_dir = pDir;
              setDirectoryHandle(pDir);
              setFolderName(pDir.name || '');
              break;
            }
          }
        } catch {}
      }
    }

    setEmbedPopup({
      isOpen: true,
      type: targetSingleId ? 'single' : type,
      total: candidateFiles.length,
      current: 1,
      currentFilename: candidateFiles[0].filename,
      status: 'processing',
      inPlaceCount: 0,
      renamedDiskCount: 0,
      message: `Embedding IPTC, EXIF & XMP and renaming ${candidateFiles.length} file(s)...`,
    });

    // Process vectors & PSDs before images so Stage D syncs each EPS/PSD's companion preview JPG with the exact matching title/keywords/basename first
    const orderedCandidates = [...candidateFiles].sort((a, b) => {
      const aExt = (a.filename || a.originalFilename || '').split('.').pop()?.toLowerCase() || '';
      const bExt = (b.filename || b.originalFilename || '').split('.').pop()?.toLowerCase() || '';
      const aVec = ['eps', 'ai', 'svg', 'psd', 'psb'].includes(aExt) ? 0 : 1;
      const bVec = ['eps', 'ai', 'svg', 'psd', 'psb'].includes(bExt) ? 0 : 1;
      return aVec - bVec;
    });

    let inPlaceCount = 0;
    let renamedDiskCount = 0;
    let downloadedCount = 0;
    const embeddedBlobs: { id: string; filename: string; blob: Blob }[] = [];
    const seenEmbeddedNames = new Set<string>();
    const syncedCompanionIds = new Set<string>();
    const processedVideoFiles: StockMetadata[] = [];

    const pushUniqueBlob = (entry: { id: string; filename: string; blob: Blob }) => {
      const key = entry.filename.toLowerCase();
      if (!seenEmbeddedNames.has(key)) {
        seenEmbeddedNames.add(key);
        embeddedBlobs.push(entry);
      }
    };

    for (let i = 0; i < orderedCandidates.length; i++) {
      const baseFile = orderedCandidates[i];
      if (syncedCompanionIds.has(baseFile.id)) {
        // Already embedded, synced, and renamed alongside its paired EPS vector in Stage D
        continue;
      }
      const file = filesRef.current.find(f => f.id === baseFile.id) || baseFile;
      setEmbedPopup(prev => ({
        ...prev,
        current: i + 1,
        currentFilename: file.filename,
        message: `Writing IPTC, EXIF & XMP and renaming ${file.filename}...`,
      }));

      // Embed EXIF, IPTC & XMP and rename the main file in-place on disk (never trigger browser download)
      const res = await saveMetadataToLocalFile(file.id, {}, activeDir, false);

      const finalFilename = res?.filename || file.filename;
      if (res && res.writtenInPlace) {
        inPlaceCount++;
      }
      if (res && res.renamedOnDisk) {
        renamedDiskCount++;
      }
      if (res && res.downloaded) {
        downloadedCount++;
      }
      if (res && res.blob) {
        pushUniqueBlob({ id: file.id, filename: finalFilename, blob: res.blob });
      }
      if (res && res.companionId) {
        syncedCompanionIds.add(res.companionId);
        if (res.companionWrittenInPlace) {
          inPlaceCount++;
        }
        if (res.companionRenamedOnDisk) {
          renamedDiskCount++;
        }
      }
      if (res && res.companionBlob && res.companionFilename) {
        pushUniqueBlob({ id: `${file.id}_comp_jpg`, filename: res.companionFilename, blob: res.companionBlob });
      }

      const latestRef = filesRef.current.find(f => f.id === file.id) || file;
      const updatedFileMeta: StockMetadata = { 
        ...latestRef, 
        status: (res && res.writtenInPlace) ? 'saved' : 'completed', 
        filename: finalFilename,
        currentDiskFilename: (res && res.renamedOnDisk) ? finalFilename : latestRef.currentDiskFilename,
        title: res?.title || latestRef.title,
        description: res?.description || latestRef.description,
        keywords: res?.keywords || latestRef.keywords,
        errorMessage: undefined 
      };

      const nameExt = finalFilename.split('.').pop()?.toLowerCase() || '';
      if (['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(nameExt)) {
        processedVideoFiles.push(updatedFileMeta);
      }

      setFiles(prev => prev.map(f => f.id === file.id ? updatedFileMeta : f));
      const fIdx = filesRef.current.findIndex(f => f.id === file.id);
      if (fIdx !== -1) {
        filesRef.current[fIdx] = updatedFileMeta;
      }

      // Small delay for fluid progress bar animation
      await new Promise(r => setTimeout(r, 40));
    }

    latestEmbeddedBlobsRef.current = embeddedBlobs;

    // For video assets, automatically generate and save/download matching Shutterstock Video Contributor CSV
    if (processedVideoFiles.length > 0) {
      try {
        const headerLine = 'Filename,Description,Keywords,Categories,Illustration,Mature Content,Editorial';
        const lines: string[] = [headerLine];
        for (const vf of processedVideoFiles) {
          const fn = vf.filename.trim();
          let desc = (vf.description || vf.title || fn.replace(/\.[^/.]+$/, '')).trim().replace(/[<>{}\r\n]/g, ' ');
          if (desc.split(/\s+/).filter(Boolean).length < 5) {
            desc = `${desc} high quality stock footage clip`.trim();
          }
          if (desc.length > 195) desc = desc.slice(0, 195).trim();
          const cleanDesc = `"${desc.replace(/"/g, '""')}"`;

          let kw = getCleanKeywordsList(vf.keywords || '', 50);
          const kwArr = kw.split(',').map(k => k.trim()).filter(Boolean);
          if (kwArr.length < 7) {
            const fillers = ['footage', 'video', 'cinematic', 'b-roll', 'motion', 'clip', 'scene'];
            for (const fill of fillers) {
              if (kwArr.length >= 7) break;
              if (!kwArr.includes(fill)) kwArr.push(fill);
            }
            kw = kwArr.join(',');
          }
          const cleanKw = `"${kw.replace(/"/g, '""')}"`;
          const cat = mapToShutterstockCategory(vf.category, vf.keywords, true);

          lines.push(`${fn},${cleanDesc},${cleanKw},${cat},no,no,no`);
        }
        const csvContent = lines.join('\r\n');
        const csvBlob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });

        if (activeDir && typeof activeDir.getFileHandle === 'function') {
          try {
            const csvHandle = await activeDir.getFileHandle('shutterstock_video_metadata.csv', { create: true });
            const cw = await csvHandle.createWritable({ keepExistingData: false });
            await cw.write(csvBlob);
            await cw.close();
          } catch {}
        }
      } catch (vidCsvErr) {
        console.warn("Shutterstock auto-video CSV error:", vidCsvErr);
      }
    }

    setEmbedPopup(prev => ({
      ...prev,
      current: candidateFiles.length,
      status: 'completed',
      inPlaceCount: Math.max(1, inPlaceCount),
      renamedDiskCount: Math.max(1, renamedDiskCount),
      message: `সফলভাবে ${Math.max(1, inPlaceCount)}টি মূল ফাইলে মেটাডাটা ও ফাইল রিনেম সরাসরি বসে গেছে!`,
    }));

    setTimeout(() => {
      setEmbedPopup(prev => (prev.status === 'completed' ? { ...prev, isOpen: false } : prev));
    }, 1800);
    promptOneClickDiskRenameIfPending(filesRef.current);
  };

  const filteredFiles = useMemo(() => {
    if (settings.metadataFor === 'all') return files;
    return files.filter(f => {
      const ext = f.fileType.toLowerCase();
      if (settings.metadataFor === 'image') return ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
      if (settings.metadataFor === 'video') return ['mp4', 'mov', 'avi', 'm4v', 'webm'].includes(ext);
      if (settings.metadataFor === 'eps') return ['eps', 'ai', 'svg'].includes(ext);
      return true;
    });
  }, [files, settings.metadataFor]);

  const activeSelectedFile = useMemo(() => {
    if (selectedFileId) {
      const found = files.find(f => f.id === selectedFileId);
      if (found) return found;
    }
    return filteredFiles[0] || null;
  }, [selectedFileId, files, filteredFiles]);

  const handleModalNavigate = useCallback((direction: 'next' | 'prev') => {
    if (!previewModalFileId || filteredFiles.length <= 1) return;
    const currentIndex = filteredFiles.findIndex(f => f.id === previewModalFileId);
    if (currentIndex === -1) return;
    if (direction === 'next') {
      const nextIndex = (currentIndex + 1) % filteredFiles.length;
      setPreviewModalFileId(filteredFiles[nextIndex].id);
    } else {
      const prevIndex = (currentIndex - 1 + filteredFiles.length) % filteredFiles.length;
      setPreviewModalFileId(filteredFiles[prevIndex].id);
    }
  }, [previewModalFileId, filteredFiles]);

  const clearAll = () => {
    // 1. Instantly abort any active vision AI requests and stop loops
    stopRef.current = true;
    if (generationAbortControllerRef.current) {
      try {
        generationAbortControllerRef.current.abort();
      } catch {}
      generationAbortControllerRef.current = null;
    }
    pendingQueueRef.current = [];
    thumbnailAbortRef.current = true;
    setIsGenerating(false);
    setIsPaused(false);

    pushUndoSnapshot(`Clear ${mode.toUpperCase()} Files`, filesRef.current, fileObjects);
    const isVector = (f: StockMetadata) => {
      const ext = (f.fileType || f.filename.split('.').pop() || '').toLowerCase();
      return ['eps', 'ai', 'svg'].includes(ext) || f.fileType === 'vector';
    };
    const isVideo = (f: StockMetadata) => {
      const ext = (f.fileType || f.filename.split('.').pop() || '').toLowerCase();
      return ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext) || f.fileType === 'video';
    };
    const targetModeFiles = filesRef.current.filter(f => {
      if (mode === 'all') return true;
      if (mode === 'vector') return isVector(f);
      if (mode === 'video') return isVideo(f);
      return !isVector(f) && !isVideo(f);
    });
    const idsToRemove = targetModeFiles.map(f => f.id);
    const idSet = new Set(idsToRemove);
    idsToRemove.forEach(id => revokeAllBlobUrlsForFile(id));
    filesRef.current = filesRef.current.filter(f => !idSet.has(f.id));
    setFiles(prev => prev.filter(f => !idSet.has(f.id)));
    setFileObjects(prev => {
      const newObjs = { ...prev };
      idsToRemove.forEach(id => delete newObjs[id]);
      return newObjs;
    });
    setSelectedFileId(null);
    setDirectoryHandle(null);
    setFolderName('');
    showNotification(`Cleared ${mode.toUpperCase()} files from workspace. Local files remain 100% safe & untouched.`, "info");
  };

  const exportCsv = () => {
    handleExport(selectedExportSite || 'csv');
  };

  const downloadWithMetadata = async (id: string, _forceDownload: boolean = false) => {
    const fileMetadata = filesRef.current.find(f => f.id === id) || files.find(f => f.id === id);
    if (!fileMetadata) return;

    let activeDir = directoryHandleRef.current || directoryHandle || (typeof window !== 'undefined' ? (window as any).__ss_active_dir : null);
    activeDir = await ensureRenamePermissionOnClick(activeDir, [fileMetadata]);

    let actualFile = fileObjects[id] || fileObjectsRef.current[id];
    if (!actualFile && fileMetadata.previewUrl) {
      try {
        const res = await fetch(fileMetadata.previewUrl);
        const blob = await res.blob();
        actualFile = new File([blob], fileMetadata.filename, { type: blob.type || 'image/jpeg' });
        (actualFile as any).__detachedInRam = true;
        fileObjectsRef.current[id] = actualFile;
        setFileObjects(prev => ({ ...prev, [id]: actualFile! }));
      } catch {}
    }
    if (!actualFile) {
      actualFile = new File([new Blob([])], fileMetadata.filename, { type: 'image/jpeg' });
      (actualFile as any).__detachedInRam = true;
      fileObjectsRef.current[id] = actualFile;
    }

    const res = await saveMetadataToLocalFile(id, fileMetadata, activeDir, false);
    const newName = res?.filename || fileMetadata.filename;
    setFiles(prev => prev.map(f => f.id === id ? { 
      ...f, 
      filename: newName,
      currentDiskFilename: (res && res.renamedOnDisk) ? newName : f.currentDiskFilename,
      title: res?.title || f.title,
      description: res?.description || f.description,
      keywords: res?.keywords || f.keywords,
      status: (res && res.writtenInPlace) ? 'saved' : 'completed', 
      errorMessage: undefined 
    } : f));
    if (res && res.renamedOnDisk) {
      showNotification(`✓ ${newName} মেইন ফাইলে সরাসরি মেটাডাটা সেভ ও নাম রিনেম হয়েছে!`, 'success');
    } else if (!promptOneClickDiskRenameIfPending(filesRef.current)) {
      showNotification(`✓ ${newName} ফাইলে মেটাডাটা সেট ও নাম রিনেম সম্পন্ন হয়েছে!`, 'success');
    }
  };

  const handleFilesAdded = (fileList: FileList | File[], handlesMap?: Record<string, any>) => {
    const rawFilesArray = Array.from(fileList).filter(f => isSupportedStockAssetFilename(f.name, f.type));

    if (rawFilesArray.length === 0) {
      setIsLoadingFiles(false);
      return;
    }

    const detectType = (f: File): { kind: 'vector' | 'video' | 'image'; ext: string } => {
      const rawExt = f.name.includes('.') ? (f.name.split('.').pop()?.toLowerCase() || '') : '';
      const mime = (f.type || '').toLowerCase();
      if (['eps', 'epsf', 'epsi', 'ai', 'svg', 'ps'].includes(rawExt) || mime.includes('postscript') || mime.includes('eps') || mime.includes('illustrator') || mime.includes('svg')) {
        const cleanExt = ['eps', 'ai', 'svg'].includes(rawExt) ? rawExt : 'eps';
        return { kind: 'vector', ext: cleanExt };
      }
      if (['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(rawExt) || mime.startsWith('video/')) {
        return { kind: 'video', ext: rawExt || 'mp4' };
      }
      if (['psd', 'psb'].includes(rawExt) || mime.includes('photoshop')) {
        return { kind: 'image', ext: rawExt || 'psd' };
      }
      if (['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'bmp', 'gif', 'heic', 'avif'].includes(rawExt) || mime.startsWith('image/')) {
        return { kind: 'image', ext: rawExt || 'jpg' };
      }
      // Preserve any other explicit extension; only default to EPS when Windows hid the extension
      return rawExt ? { kind: 'image', ext: rawExt } : { kind: 'vector', ext: 'eps' };
    };

    let vCount = 0;
    let vidCount = 0;
    let imgCount = 0;
    for (const f of rawFilesArray) {
      const { kind } = detectType(f);
      if (kind === 'vector') vCount++;
      else if (kind === 'video') vidCount++;
      else imgCount++;
    }

    // Auto-detect mode: if multiple types exist, choose 'all' so NO files are hidden in the table!
    const activeTypes = (vCount > 0 ? 1 : 0) + (vidCount > 0 ? 1 : 0) + (imgCount > 0 ? 1 : 0);
    if (activeTypes > 1) {
      setMode('all');
    } else if (vCount > 0) {
      setMode('vector');
    } else if (vidCount > 0) {
      setMode('video');
    } else {
      setMode('image');
    }

    // Deduplicate within the incoming batch itself, and replace any old workspace entry with the same name
    const seenIncoming = new Set<string>();
    const filesToProcess: File[] = [];
    for (const f of rawFilesArray) {
      const fn = f.name.toLowerCase().trim();
      if (!seenIncoming.has(fn)) {
        seenIncoming.add(fn);
        filesToProcess.push(f);
      }
    }

    // Remove any pre-existing items with the same filename so re-selecting files always shows them fresh
    if (filesRef.current.length > 0) {
      const kept = filesRef.current.filter(
        existing => !seenIncoming.has((existing.originalFilename || existing.filename || '').toLowerCase().trim()) &&
                    !seenIncoming.has((existing.filename || '').toLowerCase().trim())
      );
      if (kept.length !== filesRef.current.length) {
        filesRef.current = kept;
        setFiles(kept);
      }
    }

    // Map companion preview images (JPG/JPEG/PNG) by lowercase stem so paired EPS vectors get instant, razor-sharp previews
    const companionImgByStem = new Map<string, File>();
    for (const f of filesToProcess) {
      const { kind, ext } = detectType(f);
      if (kind === 'image' && ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
        const stem = f.name.replace(/\.[^/.]+$/, '').toLowerCase().trim();
        if (stem && !companionImgByStem.has(stem)) {
          companionImgByStem.set(stem, f);
        }
      }
    }
    for (const existing of filesRef.current) {
      const eExt = (existing.fileType || existing.filename.split('.').pop() || '').toLowerCase();
      if (['jpg', 'jpeg', 'png', 'webp'].includes(eExt)) {
        const fObj = fileObjectsRef.current[existing.id];
        if (fObj) {
          const stem = (existing.originalFilename || existing.filename).replace(/\.[^/.]+$/, '').toLowerCase().trim();
          if (stem && !companionImgByStem.has(stem)) {
            companionImgByStem.set(stem, fObj);
          }
        }
      }
    }

    const totalCount = filesToProcess.length;
    setIsLoadingFiles(true);

    const buildItem = (file: File) => {
      const { kind, ext } = detectType(file);
      const id = Math.random().toString(36).substr(2, 9);
      const isImg = kind === 'image';
      const isVid = kind === 'video';
      const isVec = kind === 'vector';

      // Ensure filename has an extension if Windows hid it
      const displayFilename = file.name.includes('.') ? file.name : `${file.name}.${ext}`;

      // Skip creating disk-backed blob: URLs for huge (>4MB) high-res images so Chrome doesn't decode 25+ 85MP bitmaps at once or lock files on Windows NTFS.
      // Instead, enqueueMemoryThumbnail generates tiny 160px JPEG thumbnails 2 at a time with zero RAM spike.
      let initialPreviewUrl: string | undefined = undefined;
      const isPsdFile = ext === 'psd' || ext === 'psb';
      if ((isImg && !isPsdFile && (ext === 'svg' || file.size <= 4 * 1024 * 1024)) || isVid) {
        try {
          initialPreviewUrl = URL.createObjectURL(file);
          registerBlobUrl(id, initialPreviewUrl);
        } catch {}
      } else if (isVec || isPsdFile) {
        try {
          initialPreviewUrl = generateVectorArtboardThumbnail(displayFilename, '');
        } catch {}
      }

      const h = handlesMap?.[file.name] || handlesMap?.[file.name.toLowerCase()] || (file as any).handle || undefined;
      if (h) {
        fileHandlesRef.current[id] = h;
      }

      const item: StockMetadata = {
        id,
        filename: displayFilename,
        originalFilename: file.name,
        initialDiskFilename: file.name,
        currentDiskFilename: file.name,
        title: '',
        description: '',
        keywords: '',
        rating: 5,
        status: 'pending',
        fileType: ext,
        previewUrl: initialPreviewUrl,
        handle: h
      };
      if ((file as any).parentDirHandle) {
        (item as any).parentDirHandle = (file as any).parentDirHandle;
      }

      // Convert/generate lightweight in-memory thumbnails via throttled queue (2 concurrent) so Windows NTFS never locks the file and 85MP folders never freeze!
      if (isImg && isPsdFile) {
        const psdStem = file.name.replace(/\.[^/.]+$/, '').toLowerCase().trim();
        const pairedImg = companionImgByStem.get(psdStem);
        if (pairedImg) {
          enqueueMemoryThumbnail(pairedImg).then(memThumb => {
            if (memThumb) {
              setFiles(prev => prev.map(it => it.id === id ? { ...it, previewUrl: memThumb } : it));
              const target = filesRef.current.find(it => it.id === id);
              if (target) target.previewUrl = memThumb;
            }
          }).catch(() => {});
        } else {
          enqueueAssetThumbnail(() => extractPsdThumbnail(file, false)).then(thumb => {
            if (thumb) {
              setFiles(prev => prev.map(it => it.id === id ? { ...it, previewUrl: thumb } : it));
              const target = filesRef.current.find(it => it.id === id);
              if (target) target.previewUrl = thumb;
            }
          }).catch(() => {});
        }
      } else if (isImg && ext !== 'svg') {
        enqueueMemoryThumbnail(file).then(memThumb => {
          if (memThumb) {
            if (initialPreviewUrl && initialPreviewUrl.startsWith('blob:')) {
              try { URL.revokeObjectURL(initialPreviewUrl); } catch {}
            }
            setFiles(prev => prev.map(it => it.id === id ? { ...it, previewUrl: memThumb } : it));
            const target = filesRef.current.find(it => it.id === id);
            if (target) target.previewUrl = memThumb;
          }
        }).catch(() => {});
      } else if (isVid) {
        enqueueAssetThumbnail(() => extractVideoThumbnail(file)).then(thumb => {
          if (thumb) {
            if (initialPreviewUrl && initialPreviewUrl.startsWith('blob:')) {
              try { URL.revokeObjectURL(initialPreviewUrl); } catch {}
            }
            setFiles(prev => prev.map(item => item.id === id ? { ...item, previewUrl: thumb } : item));
            const target = filesRef.current.find(item => item.id === id);
            if (target) target.previewUrl = thumb;
          }
        }).catch(() => {});
      } else if (isVec) {
        if (ext === 'svg') {
          renderSvgThumbnail(file).then(svgThumb => {
            if (svgThumb) {
              setFiles(prev => prev.map(item => item.id === id ? { ...item, previewUrl: svgThumb } : item));
              const target = filesRef.current.find(item => item.id === id);
              if (target) target.previewUrl = svgThumb;
            }
          }).catch(() => {});
        } else {
          const vecStem = file.name.replace(/\.[^/.]+$/, '').toLowerCase().trim();
          const pairedImg = companionImgByStem.get(vecStem);
          if (pairedImg) {
            enqueueMemoryThumbnail(pairedImg).then(memThumb => {
              if (memThumb) {
                setFiles(prev => prev.map(item => item.id === id ? { ...item, previewUrl: memThumb } : item));
                const target = filesRef.current.find(item => item.id === id);
                if (target) target.previewUrl = memThumb;
              }
            }).catch(() => {});
          } else {
            enqueueAssetThumbnail(() => extractEpsThumbnail(file, false)).then(thumb => {
              if (thumb) {
                setFiles(prev => prev.map(item => item.id === id ? { ...item, previewUrl: thumb } : item));
                const target = filesRef.current.find(item => item.id === id);
                if (target) target.previewUrl = thumb;
              }
            }).catch(() => {});
          }
        }
      }

      return { item, file, id };
    };

    // Fast initial slice: Render first 25 items immediately so UI is NEVER blank!
    const initialSlice = filesToProcess.slice(0, 25);
    const initialObjs: Record<string, File> = {};
    const initialItems: StockMetadata[] = [];

    for (const f of initialSlice) {
      const built = buildItem(f);
      initialObjs[built.id] = built.file;
      initialItems.push(built.item);
    }

    Object.assign(fileObjectsRef.current, initialObjs);
    filesRef.current = [...filesRef.current, ...initialItems];
    setFiles(prev => [...prev, ...initialItems]);
    setFileObjects(prev => ({ ...prev, ...initialObjs }));
    setSelectedFileId(initialItems[0]?.id || null);

    if (totalCount <= 25) {
      setIsLoadingFiles(false);
      showNotification(`✓ ${totalCount.toLocaleString()}টি ফাইল সফলভাবে যুক্ত হয়েছে!`, 'success');
      return;
    }

    // Stream remaining files in non-blocking micro-chunks of 30 to maintain buttery smooth 60fps
    let currentIndex = 25;
    const processRemainingChunks = () => {
      if (currentIndex >= totalCount) {
        setIsLoadingFiles(false);
        showNotification(`✓ ${totalCount.toLocaleString()}টি ফাইল সফলভাবে যুক্ত হয়েছে!`, 'success');
        return;
      }

      const nextBatch = filesToProcess.slice(currentIndex, currentIndex + 30);
      currentIndex += 30;

      const chunkObjs: Record<string, File> = {};
      const chunkItems: StockMetadata[] = [];

      for (const f of nextBatch) {
        const built = buildItem(f);
        chunkObjs[built.id] = built.file;
        chunkItems.push(built.item);
      }

      Object.assign(fileObjectsRef.current, chunkObjs);
      filesRef.current = [...filesRef.current, ...chunkItems];
      setFiles(prev => [...prev, ...chunkItems]);
      setFileObjects(prev => ({ ...prev, ...chunkObjs }));

      if (currentIndex < totalCount) {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(processRemainingChunks);
        } else {
          setTimeout(processRemainingChunks, 0);
        }
      } else {
        setIsLoadingFiles(false);
        showNotification(`✓ ${totalCount.toLocaleString()}টি ফাইল সফলভাবে যুক্ত হয়েছে!`, 'success');
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(processRemainingChunks);
    } else {
      setTimeout(processRemainingChunks, 0);
    }
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const onDragLeave = () => {
    setIsDragging(false);
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    // Snapshot dataTransfer.files and launch getAsFileSystemHandle() calls synchronously BEFORE any await
    // (Chrome clears DataTransferItemList immediately after the first await!)
    const fallbackDroppedFiles = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
    const handlePromises: Promise<any>[] = [];
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      for (let i = 0; i < e.dataTransfer.items.length; i++) {
        const item = e.dataTransfer.items[i];
        if (typeof (item as any).getAsFileSystemHandle === 'function') {
          handlePromises.push(
            Promise.resolve((item as any).getAsFileSystemHandle()).catch(() => null)
          );
        }
      }
    }

    const handlesMap: Record<string, any> = {};
    const droppedDirFiles: File[] = [];
    const resolvedHandles = await Promise.all(handlePromises);

    const scanDroppedDir = async (dirH: any, depth: number = 0) => {
      if (depth > 4) return;
      try {
        for await (const entry of dirH.values()) {
          if (entry.kind === 'file') {
            const entryName = entry.name || '';
            if (!isSupportedStockAssetFilename(entryName)) continue;
            try {
              const rawDf = await entry.getFile();
              const df = await detachFileToRam(rawDf, entry, dirH);
              handlesMap[df.name] = entry;
              handlesMap[df.name.toLowerCase()] = entry;
              droppedDirFiles.push(df);
            } catch {}
          } else if (entry.kind === 'directory' && depth < 4) {
            const subName = (entry.name || '').toLowerCase();
            if (!subName.startsWith('.')) {
              await scanDroppedDir(entry, depth + 1);
            }
          }
        }
      } catch {}
    };

    // Request readwrite permission on dropped directory handles first
    let hasDroppedDir = false;
    for (const h of resolvedHandles) {
      if (!h || h.kind !== 'directory') continue;
      hasDroppedDir = true;
      try {
        if (typeof h.queryPermission === 'function') {
          const qp = await h.queryPermission({ mode: 'readwrite' });
          if (qp !== 'granted' && typeof h.requestPermission === 'function') {
            await h.requestPermission({ mode: 'readwrite' });
          }
        }
      } catch {}
    }

    let declinedDroppedFilePerm = false;
    for (const h of resolvedHandles) {
      if (!h) continue;
      try {
        if (h.kind === 'file') {
          if (!isSupportedStockAssetFilename(h.name || '')) continue;
          if (!hasDroppedDir && !declinedDroppedFilePerm && typeof h.queryPermission === 'function') {
            try {
              const qp = await h.queryPermission({ mode: 'readwrite' });
              if (qp !== 'granted' && typeof h.requestPermission === 'function') {
                const req = await h.requestPermission({ mode: 'readwrite' });
                if (req !== 'granted') {
                  declinedDroppedFilePerm = true;
                }
              }
            } catch {
              declinedDroppedFilePerm = true;
            }
          }
          handlesMap[h.name] = h;
          handlesMap[h.name.toLowerCase()] = h;
        } else if (h.kind === 'directory') {
          setDirectoryHandle(h);
          directoryHandleRef.current = h;
          if (typeof window !== 'undefined') (window as any).__ss_active_dir = h;
          setFolderName(h.name);
          saveDirHandleToIdb(h);
          await scanDroppedDir(h, 0);
        }
      } catch {}
    }

    if (droppedDirFiles.length > 0) {
      handleFilesAdded(droppedDirFiles, handlesMap);
      return;
    }

    if (fallbackDroppedFiles.length > 0) {
      handleFilesAdded(fallbackDroppedFiles, handlesMap);
    }
  };

  if (isAppLoading) {
    return (
      <div className="fixed inset-0 bg-background flex flex-col items-center justify-center gap-6 z-[200]">
        <div className="relative">
          <div className="w-24 h-24 border-8 border-blue-500/10 border-t-blue-500 rounded-full animate-spin" />
          <div className="absolute inset-0 flex items-center justify-center">
            <Sparkles size={32} className="text-blue-500 animate-pulse" />
          </div>
        </div>
        <div className="text-center space-y-2">
          <h2 className="text-xl font-black text-foreground uppercase tracking-[0.3em]">Initializing Engine</h2>
          <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest animate-pulse">Loading your professional workspace...</p>
        </div>
      </div>
    );
  }

  return (
    <div 
      className="flex flex-col h-screen bg-background text-foreground overflow-hidden font-sans selection:bg-blue-500/30 transition-colors duration-300 relative"
      onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={onDrop}
    >
      {/* Drag Overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-[200] bg-blue-600/20 backdrop-blur-sm border-4 border-dashed border-blue-500 flex items-center justify-center pointer-events-none animate-in fade-in duration-200">
          <div className="bg-background/90 p-8 rounded-2xl shadow-2xl border border-blue-500/50 flex flex-col items-center gap-4 scale-110 transition-transform">
            <div className="w-20 h-20 bg-blue-500 rounded-full flex items-center justify-center shadow-lg shadow-blue-500/30">
              <Upload size={40} className="text-white animate-bounce" />
            </div>
            <div className="text-center">
              <h2 className="text-xl font-black uppercase tracking-tighter">Drop Files to Upload</h2>
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest mt-1">Images, Videos, and EPS Vectors</p>
            </div>
          </div>
        </div>
      )}




      <MetaMasterView
        files={files}
        setFiles={setFiles}
        selectedFileId={selectedFileId}
        setSelectedFileId={setSelectedFileId}
        openPreviewModal={openPreviewModal}
        mode={mode}
        setMode={setMode}
        theme={theme}
        setTheme={setTheme}
        settings={settings}
        setSettings={setSettings}
        genOptions={genOptions}
        setGenOptions={setGenOptions}
        activeKey={activeKey}
        setActiveKey={setActiveKey}
        apiConfig={apiConfig}
        setIsSettingsOpen={setIsSettingsOpen}
        setIsContactOpen={setIsContactOpen}
        setIsExtensionsOpen={setIsExtensionsOpen}
        setIsManageKeysOpen={setIsManageKeysOpen}
        onOpenAdmin={() => setIsAdminModalOpen(true)}
        onOpenAdminLogin={() => setIsAdminLoginOpen(true)}
        openExtensionsWithTab={(tab) => {
          setExtensionInitialTab(tab);
          setIsExtensionsOpen(true);
        }}
        handleFileSelectDirect={handleFileSelectDirect}
        handleDirectorySelect={handleDirectorySelect}
        isLoadingFiles={isLoadingFiles}
        startGeneration={startGeneration}
        handleStopGeneration={handleStopGeneration}
        isGenerating={isGenerating}
        isPaused={isPaused}
        setIsPaused={setIsPaused}
        clearAll={clearAll}
        selectedExportSite={selectedExportSite}
        setSelectedExportSite={setSelectedExportSite}
        handleExport={handleExport}
        renameAllByTitle={renameAllByTitle}
        handleEmbed={handleEmbed}
        showNotification={showNotification}
        folderName={folderName}
        directoryHandle={directoryHandle}
        fsApiBlocked={fsApiBlocked}
      />

      {/* Settings Modal (Full-Display Studio Configuration) */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        setSettings={setSettings}
        genOptions={genOptions}
        setGenOptions={setGenOptions}
        setIsManageKeysOpen={setIsManageKeysOpen}
        showNotification={showNotification}
        renameAllByTitle={renameAllByTitle}
        handleApplyAffixesToAllFiles={handleApplyAffixesToAllFiles}
        newKeyword={newKeyword}
        setNewKeyword={setNewKeyword}
      />

      {/* History Modal (Windows Style) */}
      {isHistoryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-2xl bg-background border border-border rounded-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-3 border-b border-border flex items-center justify-between bg-muted">
              <div className="flex items-center gap-2">
                <HistoryIcon size={16} className="text-muted-foreground" />
                <h3 className="font-bold text-[11px] uppercase tracking-widest text-foreground">Batch History</h3>
              </div>
              <button onClick={() => setIsHistoryOpen(false)} className="p-1 hover:bg-red-500 hover:text-white rounded text-muted-foreground transition-all">
                <X size={16} />
              </button>
            </div>
            <div className="p-6 max-h-[60vh] overflow-y-auto custom-scrollbar space-y-3 bg-background">
              {/* Active Undo Snapshots */}
              {undoSnapshots.length > 0 && (
                <div className="mb-4 pb-4 border-b border-border/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-widest text-amber-500 flex items-center gap-1.5">
                      <Undo2 size={12} strokeWidth={2.5} />
                      Active Undo Points ({undoSnapshots.length})
                    </span>
                    <button
                      onClick={() => {
                        handleUndoBulk();
                        setIsHistoryOpen(false);
                      }}
                      className="text-[10px] font-bold text-amber-400 hover:text-amber-300 underline cursor-pointer"
                    >
                      Undo Latest (Ctrl+Z)
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {undoSnapshots.slice().reverse().map((snap, idx) => (
                      <div key={snap.id} className="p-2.5 bg-amber-500/10 border border-amber-500/25 rounded-sm flex items-center justify-between text-xs">
                        <div>
                          <div className="font-bold text-amber-200 text-[11px] flex items-center gap-1.5">
                            <span>#{undoSnapshots.length - idx}</span>
                            <span>{snap.actionName}</span>
                          </div>
                          <div className="text-[10px] text-amber-400/80">
                            {new Date(snap.timestamp).toLocaleTimeString()} • {snap.files.length} assets before modification
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            setFiles(snap.files);
                            if (snap.fileObjects) setFileObjects(snap.fileObjects);
                            setIsHistoryOpen(false);
                            showNotification(`✓ Reverted to snapshot "${snap.actionName}"! Restored ${snap.files.length} files.`, "success");
                          }}
                          className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded text-[10px] font-black uppercase tracking-wider cursor-pointer shadow-xs active:scale-95"
                        >
                          Revert Here
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {history.length === 0 && undoSnapshots.length === 0 ? (
                <div className="py-20 flex flex-col items-center justify-center text-muted-foreground/30 space-y-4">
                  <Clock size={48} strokeWidth={1} className="opacity-10" />
                  <p className="text-[10px] font-bold uppercase tracking-widest">NO HISTORY FOUND</p>
                </div>
              ) : (
                history.map(item => (
                  <div key={item.id} className="p-4 bg-muted border border-border rounded-sm flex items-center justify-between hover:bg-blue-500/5 hover:border-blue-500/20 transition-all group">
                    <div>
                      <div className="text-[10px] font-bold text-muted-foreground uppercase">{new Date(item.timestamp).toLocaleString()}</div>
                      <div className="text-[9px] text-muted-foreground font-bold uppercase tracking-widest mt-1">{item.files.length} ASSETS PROCESSED</div>
                    </div>
                    <button 
                      onClick={() => { setFiles(item.files); setIsHistoryOpen(false); }}
                      className="text-[10px] font-black bg-blue-500 hover:bg-blue-400 text-white px-4 py-2 rounded-md transition-all shadow-lg shadow-blue-500/20 uppercase tracking-widest active:scale-95"
                    >
                      RESTORE BATCH
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="p-4 bg-muted border-t border-border flex justify-end">
              <button 
                onClick={() => { setHistory([]); localStorage.removeItem(HISTORY_KEY); }}
                className="text-[10px] font-black text-red-400 hover:text-red-300 uppercase tracking-widest"
              >
                CLEAR ALL HISTORY
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ultra-Slim & Compact Low-Height In-Place Embed Progress Popup */}
      {embedPopup.isOpen && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-2 bg-black/50 backdrop-blur-2xs animate-in fade-in duration-100 pointer-events-auto">
          <div className="w-full max-w-[340px] bg-[#091524]/95 text-slate-100 border border-emerald-500/60 rounded-lg shadow-[0_4px_20px_rgba(0,0,0,0.7)] py-2 px-3 flex flex-col gap-1.5 animate-in zoom-in-95 duration-100">
            {/* Header Row: Status Icon, Title, Badge, %, Close */}
            <div className="flex items-center justify-between gap-1.5 h-5">
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="w-4.5 h-4.5 rounded-full bg-emerald-500/20 border border-emerald-500/50 flex items-center justify-center text-emerald-400 shrink-0">
                  {embedPopup.status === 'processing' ? (
                    <RefreshCw size={10} className="animate-spin text-emerald-400" />
                  ) : (
                    <CheckCircle2 size={11} className="text-emerald-400" />
                  )}
                </div>
                <span className="font-bold text-[11px] text-white truncate">
                  {embedPopup.status === 'processing' 
                    ? 'Embedding metadata...' 
                    : 'Renamed & Embedded In-Place!'}
                </span>
                <span className="text-[8px] px-1 py-0.2 rounded bg-emerald-500/25 text-emerald-300 font-mono font-bold tracking-tight shrink-0">
                  DISK EMBEDDED
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="font-mono font-bold text-emerald-400 text-[10.5px]">
                  {Math.round(((embedPopup.current) / Math.max(1, embedPopup.total)) * 100)}%
                </span>
                <button 
                  type="button"
                  onClick={() => setEmbedPopup(prev => ({ ...prev, isOpen: false }))}
                  className="p-0.5 hover:bg-white/10 rounded text-slate-400 hover:text-white transition-colors cursor-pointer"
                  title="Close"
                >
                  <X size={12} />
                </button>
              </div>
            </div>

            {/* Ultra-Slim 3px Progress Bar */}
            <div className="w-full h-1 bg-slate-800/90 rounded-full overflow-hidden border border-slate-700/50">
              <div 
                className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400 rounded-full transition-all duration-100 shadow-[0_0_8px_rgba(16,185,129,0.9)]"
                style={{ width: `${Math.round(((embedPopup.current) / Math.max(1, embedPopup.total)) * 100)}%` }}
              />
            </div>

            {/* Slim Status / Filename Row */}
            <div className="flex items-center justify-between text-[9.5px] gap-2 leading-none">
              <span className="text-slate-300 truncate font-mono flex items-center gap-1 min-w-0">
                <span className="text-emerald-400 font-bold shrink-0">[{embedPopup.current}/{embedPopup.total}]</span>
                <span className="text-slate-200 truncate max-w-[200px]" title={embedPopup.currentFilename}>
                  {embedPopup.currentFilename || 'Processing...'}
                </span>
              </span>
              <span className="text-emerald-400 font-semibold shrink-0">
                {embedPopup.status === 'completed' 
                  ? `✓ Saved & Renamed (${embedPopup.total})` 
                  : 'IPTC/EXIF/XMP'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Adobe Automation & Metadata Embed Modal */}
      {isEmbedModalOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-3xl bg-background border border-border rounded-md overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
            <div className="p-4 border-b border-border flex items-center justify-between bg-muted/60">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-primary/10 text-primary rounded-sm border border-primary/20">
                  <Sparkles size={18} />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm uppercase tracking-widest text-foreground">
                    Adobe Automation & Metadata Embedding
                  </h3>
                  <p className="text-[11px] text-muted-foreground font-medium">
                    Auto-Rename on disk and embed Title, Description & Keywords into Photoshop & Illustrator
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setIsEmbedModalOpen(false)} 
                className="p-1.5 hover:bg-secondary rounded-sm text-muted-foreground hover:text-foreground transition-all border border-transparent hover:border-border"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto bg-background">
              {/* Folder Connection Banner */}
              <div className={cn(
                "p-4 rounded-md border flex items-center justify-between gap-4",
                directoryHandle 
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200" 
                  : "bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200"
              )}>
                <div className="flex items-center gap-3">
                  <div className={cn(
                    "p-2 rounded-sm",
                    directoryHandle ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/20 text-amber-600 dark:text-amber-400"
                  )}>
                    <FolderPlus size={20} />
                  </div>
                  <div>
                    <div className="font-black text-xs uppercase tracking-wider">
                      {directoryHandle ? "Local Folder Connected" : "No Local Folder Selected"}
                    </div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      {directoryHandle 
                        ? `Direct in-place file replacement & auto-renaming active for connected folder.` 
                        : `Connect your folder so newly titled files are written and old files are cleanly replaced in the same folder.`}
                    </div>
                  </div>
                </div>

                {!directoryHandle && (
                  <button 
                    onClick={async () => {
                      await handleDirectorySelect();
                    }}
                    className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs rounded-sm transition-all whitespace-nowrap shadow-sm"
                  >
                    Connect Folder
                  </button>
                )}
              </div>

              {/* Action Cards Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Photoshop Automation Card */}
                <div className="p-4 rounded-md border border-border bg-secondary/40 flex flex-col justify-between space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-widest bg-blue-500/20 text-blue-600 dark:text-blue-400 rounded-sm border border-blue-500/30">
                        Photoshop (.JSX)
                      </span>
                      <FileImage size={18} className="text-blue-500" />
                    </div>
                    <h4 className="font-bold text-sm text-foreground">Adobe Photoshop Automation</h4>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Generates a JavaScript script that automatically opens your image files, writes Title, Caption, and Keywords into <strong className="text-foreground">File Info (IPTC/XMP)</strong>, renames the file with your clean title, and saves in the same folder.
                    </p>
                    <div className="bg-background/80 p-2.5 rounded-sm border border-border text-[11px] text-muted-foreground space-y-1">
                      <div className="font-bold text-foreground text-[10px] uppercase tracking-wider">How to run in Photoshop:</div>
                      <div>1. Open Photoshop &rarr; <code>File &gt; Scripts &gt; Browse...</code></div>
                      <div>2. Select the downloaded <code>.jsx</code> file and select your image folder!</div>
                    </div>
                  </div>
                  <button 
                    onClick={downloadPhotoshopScript}
                    className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-black uppercase tracking-widest rounded-sm transition-all shadow-sm flex items-center justify-center gap-2"
                  >
                    <Download size={14} /> Download Photoshop Script
                  </button>
                </div>

                {/* Illustrator Automation Card */}
                <div className="p-4 rounded-md border border-border bg-secondary/40 flex flex-col justify-between space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-widest bg-orange-500/20 text-orange-600 dark:text-orange-400 rounded-sm border border-orange-500/30">
                        Illustrator (.JSX)
                      </span>
                      <Layers size={18} className="text-orange-500" />
                    </div>
                    <h4 className="font-bold text-sm text-foreground">Adobe Illustrator Automation</h4>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Batch opens EPS vectors in Adobe Illustrator, injects XMP Title, Caption, and Keywords into document metadata, renames the vector with your clean title, and saves as stock-standard EPS10.
                    </p>
                    <div className="bg-background/80 p-2.5 rounded-sm border border-border text-[11px] text-muted-foreground space-y-1">
                      <div className="font-bold text-foreground text-[10px] uppercase tracking-wider">How to run in Illustrator:</div>
                      <div>1. Open Illustrator &rarr; <code>File &gt; Scripts &gt; Other Script...</code></div>
                      <div>2. Select the downloaded <code>.jsx</code> file and choose your vector folder!</div>
                    </div>
                  </div>
                  <button 
                    onClick={downloadIllustratorScript}
                    className="w-full py-2.5 bg-orange-600 hover:bg-orange-500 text-white text-xs font-black uppercase tracking-widest rounded-sm transition-all shadow-sm flex items-center justify-center gap-2"
                  >
                    <Download size={14} /> Download Illustrator Script
                  </button>
                </div>
              </div>

              {/* Direct In-Place Folder Renaming & Embed */}
              <div className="p-4 rounded-md border border-border bg-muted/30 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-bold text-xs uppercase tracking-wider text-foreground flex items-center gap-2">
                    <FolderCheck size={16} className="text-emerald-500" /> Direct In-Place Disk Renaming & Embed
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Directly saves embedded EXIF/IPTC/XMP directly inside your local image files with the new title name (no extra files).
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button 
                    onClick={handleEmbedAll}
                    disabled={isGenerating || files.length === 0}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-widest rounded-sm transition-all shadow-sm disabled:opacity-50 flex items-center gap-2"
                  >
                    <Sparkles size={14} /> Run Direct In-Place Embed
                  </button>
                </div>
              </div>

              {/* Download All as ZIP */}
              <div className="p-4 rounded-md border border-border bg-secondary/20 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-bold text-xs uppercase tracking-wider text-foreground flex items-center gap-2">
                    <Download size={16} className="text-primary" /> Download Complete Bundle (.ZIP)
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Packages all files renamed with your Titles, embedded 5-star metadata directly inside, and Adobe .jsx scripts in one clean zip file.
                  </div>
                </div>
                <button 
                  onClick={handleDownloadZip}
                  className="px-5 py-2.5 bg-foreground text-background hover:bg-foreground/90 font-black text-xs uppercase tracking-widest rounded-sm transition-all shadow-sm flex items-center gap-2 shrink-0"
                >
                  <Download size={14} /> Download Everything (.ZIP)
                </button>
              </div>
            </div>

            <div className="p-4 bg-muted border-t border-border flex justify-end">
              <button 
                onClick={() => setIsEmbedModalOpen(false)}
                className="px-4 py-2 bg-secondary hover:bg-secondary/80 text-foreground text-xs font-bold uppercase tracking-wider rounded-sm transition-all border border-border"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Error Modal */}
      {errorModal.isOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-background border border-red-500/30 rounded-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-3 border-b border-red-500/20 flex items-center justify-between bg-red-500/5">
              <div className="flex items-center gap-2 text-red-500">
                <AlertCircle size={16} />
                <h3 className="font-bold text-[11px] uppercase tracking-widest">ERROR DETAILS</h3>
              </div>
              <button 
                onClick={() => setErrorModal(prev => ({ ...prev, isOpen: false }))} 
                className="p-1 hover:bg-red-500 hover:text-white rounded text-muted-foreground transition-all"
              >
                <X size={16} />
              </button>
            </div>
            
            <div className="p-6 space-y-4 bg-background">
              <div className="space-y-1">
                <label className="text-[9px] font-black text-muted-foreground uppercase tracking-widest">FILE NAME</label>
                <div className="text-[11px] font-bold text-foreground bg-muted p-2 rounded-sm border border-border truncate">
                  {errorModal.filename}
                </div>
              </div>
              
              <div className="space-y-1">
                <label className="text-[9px] font-black text-muted-foreground uppercase tracking-widest">ERROR MESSAGE</label>
                <div className="text-[12px] font-bold text-red-400 bg-red-500/5 p-4 rounded-sm border border-red-500/20 leading-relaxed break-words">
                  {errorModal.message}
                </div>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                {errorModal.filename.includes('Browser Picker Fallback') && (
                  <>
                    <label
                      htmlFor="file-upload"
                      onClick={() => setErrorModal(prev => ({ ...prev, isOpen: false }))}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-[11.5px] font-black uppercase tracking-wider rounded-sm transition-all shadow-lg text-center cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      📄 SELECT FILE (ফাইল সিলেক্ট করুন)
                    </label>
                    <label
                      htmlFor="folder-upload"
                      onClick={() => setErrorModal(prev => ({ ...prev, isOpen: false }))}
                      className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-black uppercase tracking-wider rounded-sm transition-all shadow-lg text-center cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      📂 SELECT FOLDER (পুরো ফোল্ডার লোড করুন)
                    </label>
                  </>
                )}
                {errorModal.filename.includes('Disk Rename Permission') && (
                  <button
                    type="button"
                    onClick={async () => {
                      setErrorModal(prev => ({ ...prev, isOpen: false }));
                      await renameAllByTitle();
                    }}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-[12px] font-black uppercase tracking-wider rounded-sm transition-all shadow-lg text-center cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    📂 এখনই মেইন ফাইলের নাম রিনেম করুন (১ ক্লিক → Select Folder)
                  </button>
                )}
                {errorModal.filename.includes('Folder Permission') && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorModal(prev => ({ ...prev, isOpen: false }));
                        handleFileSelectDirect();
                      }}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-[11.5px] font-black uppercase tracking-wider rounded-sm transition-all shadow-lg text-center cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      📂 এই ফোল্ডারের সব মেইন ফাইল একসাথে সিলেক্ট করুন (Ctrl+A -&gt; Open)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorModal(prev => ({ ...prev, isOpen: false }));
                        handleDirectorySelect();
                      }}
                      className="w-full py-2.5 bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-black uppercase tracking-wider rounded-sm transition-all shadow-lg cursor-pointer"
                    >
                      📁 অন্য ফোল্ডার সিলেক্ট করুন (D: Drive - Full Folder Permission)
                    </button>
                  </>
                )}
                <button 
                  onClick={() => setErrorModal(prev => ({ ...prev, isOpen: false }))}
                  className="w-full py-2 bg-red-500 hover:bg-red-400 text-white text-[10px] font-black uppercase tracking-widest rounded-sm transition-all shadow-lg shadow-red-500/20 active:scale-[0.98]"
                >
                  CLOSE WINDOW
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* High-Resolution EPS Vector & Asset Preview Modal */}
      {previewModalFile && (
        <div 
          className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200"
          onClick={() => setPreviewModalFileId(null)}
        >
          <div 
            className="w-full max-w-4xl max-h-[92vh] bg-background border border-border rounded-lg overflow-hidden shadow-2xl flex flex-col animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-3 border-b border-border flex items-center justify-between bg-muted/40">
              <div className="flex items-center gap-2 min-w-0">
                <Eye size={16} className="text-primary shrink-0" />
                <h3 className="font-bold text-xs uppercase tracking-widest text-foreground truncate max-w-md">
                  {previewModalFile.filename}
                </h3>
                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 shrink-0">
                  {previewModalFile.fileType.toUpperCase()}
                </span>
                {previewModalFile.rating && (
                  <span className="text-[11px] font-bold text-amber-500 flex items-center gap-0.5 shrink-0">
                    ★ {previewModalFile.rating}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {/* Zoom & Scale Controls */}
                <div className="flex items-center gap-1 bg-background/80 rounded border border-border/60 px-1 py-0.5 mr-1">
                  <button
                    onClick={() => setPreviewZoom(prev => Math.max(0.5, Number((prev - 0.25).toFixed(2))))}
                    className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                    title="Zoom Out (-)"
                  >
                    <ZoomOut size={13} />
                  </button>
                  <button
                    onClick={() => setPreviewZoom(1)}
                    className={cn(
                      "px-1.5 py-0.5 text-[10px] font-bold rounded transition-all cursor-pointer",
                      previewZoom === 1 ? "bg-primary/20 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"
                    )}
                    title="100% Scale / Actual View"
                  >
                    100%
                  </button>
                  <button
                    onClick={() => setPreviewZoom(prev => Math.min(3, Number((prev + 0.25).toFixed(2))))}
                    className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                    title="Zoom In (+)"
                  >
                    <ZoomIn size={13} />
                  </button>
                </div>

                {['eps', 'ai', 'svg', 'psd', 'psb'].includes((previewModalFile.fileType || '').toLowerCase()) && (
                  <button 
                    onClick={async () => {
                      const fObj = fileObjects[previewModalFile.id] || fileObjectsRef.current[previewModalFile.id];
                      if (!fObj) return;
                      const lowerExt = (previewModalFile.fileType || previewModalFile.filename.split('.').pop() || '').toLowerCase();
                      const isPsdExt = ['psd', 'psb'].includes(lowerExt);
                      showNotification(isPsdExt ? "Rendering high-definition Photoshop PSD preview..." : "Rendering high-definition vector preview...", "info");
                      const thumb = lowerExt === 'svg'
                        ? await renderSvgThumbnail(fObj)
                        : isPsdExt
                          ? await extractPsdThumbnail(fObj, false, true)
                          : await extractEpsThumbnail(fObj, false, true);
                      if (thumb) {
                        setFiles(prev => prev.map(f => f.id === previewModalFile.id ? { ...f, previewUrl: thumb } : f));
                        const target = filesRef.current.find(f => f.id === previewModalFile.id);
                        if (target) target.previewUrl = thumb;
                        showNotification("✓ Preview updated successfully!", "success");
                      }
                    }}
                    className="p-1.5 hover:bg-amber-500/10 rounded text-amber-500 dark:text-amber-400 hover:text-amber-300 transition-all cursor-pointer border border-amber-500/30 flex items-center gap-1 text-[10px] font-bold"
                    title="Re-render high-definition artwork preview"
                  >
                    <RefreshCw size={13} />
                    <span className="hidden sm:inline">Render</span>
                  </button>
                )}

                <button 
                  onClick={() => handleModalNavigate('prev')}
                  className="p-1.5 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition-all cursor-pointer border border-border/50"
                  title="Previous Asset (পূর্ববর্তী ফাইল)"
                >
                  <ChevronLeft size={16} />
                </button>
                <button 
                  onClick={() => handleModalNavigate('next')}
                  className="p-1.5 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition-all cursor-pointer border border-border/50"
                  title="Next Asset (পরবর্তী ফাইল)"
                >
                  <ChevronRight size={16} />
                </button>
                <div className="w-px h-4 bg-border mx-1" />
                <button 
                  onClick={() => setPreviewModalFileId(null)} 
                  className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                  title="Close"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
              {/* Media Preview Stage */}
              <div className="w-full bg-slate-950/95 rounded-md border border-border/80 flex items-center justify-center p-4 min-h-[300px] max-h-[500px] overflow-auto custom-scrollbar relative">
                {(() => {
                  const fObj = fileObjects[previewModalFile.id] || fileObjectsRef.current[previewModalFile.id];
                  const ext = (previewModalFile.fileType || previewModalFile.filename.split('.').pop() || '').toLowerCase();
                  const isVid = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext);
                  const previewSrc = previewModalFile.previewUrl;

                  if (!previewSrc && !fObj && !previewModalVideoUrl) {
                    return (
                      <div className="flex flex-col items-center justify-center text-muted-foreground gap-3 p-8">
                        <FileText size={56} className="stroke-1 text-muted-foreground/60" />
                        <span className="text-xs uppercase tracking-widest font-bold">No visual preview available</span>
                      </div>
                    );
                  }

                  if (isVid) {
                    const isStaticPoster = Boolean(previewModalFile.previewUrl && previewModalFile.previewUrl.startsWith('data:image/'));
                    const videoSrc = previewModalVideoUrl || (!isStaticPoster ? previewModalFile.previewUrl : undefined);

                    const formatTime = (secs: number) => {
                      if (isNaN(secs) || secs < 0) return '00:00';
                      const m = Math.floor(secs / 60);
                      const s = Math.floor(secs % 60);
                      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
                    };

                    if (videoSrc) {
                      return (
                        <div className="flex flex-col items-center justify-center max-h-[480px] w-full relative">
                          <video 
                            key={previewModalFile.id}
                            id="active-preview-video"
                            ref={previewVideoRef}
                            src={videoSrc} 
                            poster={isStaticPoster ? previewModalFile.previewUrl : undefined}
                            controls 
                            autoPlay 
                            loop
                            muted 
                            playsInline 
                            onLoadedData={(e) => {
                              try {
                                const v = e.currentTarget;
                                if (v.paused) {
                                  v.play().catch(() => {});
                                }
                              } catch {}
                            }}
                            onTimeUpdate={(e) => {
                              const v = e.currentTarget;
                              setVideoCurrentTime(v.currentTime);
                              if (v.duration && !isNaN(v.duration)) setVideoDuration(v.duration);
                            }}
                            className="max-h-[390px] max-w-full rounded shadow-md object-contain bg-black border border-slate-800"
                          />

                          {/* Live Video Control & Frame Capture Bar */}
                          <div className="w-full mt-2.5 px-3 py-1.5 bg-slate-900/90 backdrop-blur-md rounded border border-purple-500/40 flex items-center justify-between gap-2 flex-wrap shadow-md">
                            <div className="flex items-center gap-2 text-purple-200 text-xs">
                              <Film size={14} className="text-purple-400" />
                              <span className="font-bold text-white text-[11px]">Active Scene (Auto-Playing):</span>
                              <span className="font-mono text-[10px] bg-black/60 px-2 py-0.5 rounded text-purple-300 border border-purple-500/30">
                                ⏱ {formatTime(videoCurrentTime)} / {formatTime(videoDuration)}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCaptureVideoFrame(false)}
                                className="px-2.5 py-1 bg-purple-950/80 hover:bg-purple-900 text-purple-200 border border-purple-500/50 rounded text-[10.5px] font-bold cursor-pointer transition-all flex items-center gap-1 active:scale-95"
                                title="এই দৃশ্যটিকে টেবিলে মূল থাম্বনেইল হিসেবে সেট করুন"
                              >
                                <Camera size={12} />
                                <span>Set as Thumbnail</span>
                              </button>

                              <button
                                type="button"
                                disabled={isGenerating || previewModalFile.status === 'generating'}
                                onClick={() => handleCaptureVideoFrame(true)}
                                className="px-3 py-1 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded text-[10.5px] font-bold cursor-pointer transition-all flex items-center gap-1.5 shadow-md active:scale-95 disabled:opacity-50"
                                title="ভিডিওর বর্তমান দৃশ্য থেকে মেটাডাটা তৈরি করুন (Capture Frame & Generate AI)"
                              >
                                <Sparkles size={12} className="text-amber-300" />
                                <span>Capture Frame & Generate AI</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    if (isStaticPoster) {
                      return (
                        <div className="relative flex flex-col items-center justify-center max-h-[460px] max-w-full overflow-auto">
                          <img 
                            src={previewModalFile.previewUrl} 
                            alt={previewModalFile.filename} 
                            style={{ transform: `scale(${previewZoom})`, transformOrigin: 'center center', transition: 'transform 0.2s ease-out' }}
                            className="max-h-[440px] max-w-full rounded shadow-md object-contain select-none"
                            referrerPolicy="no-referrer"
                          />
                          <div className="absolute top-2 left-2 bg-black/80 backdrop-blur-xs text-purple-300 text-[10px] font-bold px-2 py-0.5 rounded border border-purple-500/40 flex items-center gap-1 shadow-md z-10">
                            🎬 Video Keyframe Preview ({ext.toUpperCase()})
                            {previewZoom !== 1 && <span className="text-white/80 font-mono ml-1">({Math.round(previewZoom * 100)}%)</span>}
                          </div>
                        </div>
                      );
                    }
                  }

                  if (['eps', 'ai', 'svg', 'psd', 'psb'].includes(ext)) {
                    const isPsdExt = ['psd', 'psb'].includes(ext);
                    const hasRealArtworkPreview = Boolean(previewModalFile.previewUrl && !isPlaceholderVectorPreview(previewModalFile.previewUrl));
                    if (hasRealArtworkPreview) {
                      return (
                        <div className="relative flex flex-col items-center justify-center max-h-[460px] max-w-full overflow-auto w-full custom-scrollbar">
                          <img 
                            src={previewModalFile.previewUrl} 
                            alt={previewModalFile.filename} 
                            style={{ transform: `scale(${previewZoom})`, transformOrigin: 'center center', transition: 'transform 0.2s ease-out' }}
                            className="max-h-[440px] max-w-full rounded shadow-md object-contain select-none bg-white"
                            referrerPolicy="no-referrer"
                          />
                          <div className={cn(
                            "absolute top-2 left-2 bg-black/80 backdrop-blur-xs text-[10px] font-bold px-2 py-0.5 rounded border flex items-center gap-1 shadow-md z-10",
                            isPsdExt ? "text-cyan-300 border-cyan-500/40" : "text-amber-300 border-amber-500/40"
                          )}>
                            {isPsdExt ? `🎨 Photoshop PSD Preview (${ext.toUpperCase()})` : `✨ Vector Illustration Preview (${ext.toUpperCase()})`}
                            {previewZoom !== 1 && <span className="text-white/80 font-mono ml-1">({Math.round(previewZoom * 100)}%)</span>}
                          </div>
                        </div>
                      );
                    }
                    if (fObj) {
                      // Trigger real extraction immediately (guarded so it doesn't fire duplicate concurrent requests)
                      if (!previewRenderInFlightRef.current.has(previewModalFile.id)) {
                        previewRenderInFlightRef.current.add(previewModalFile.id);
                        const renderPromise = ext === 'svg'
                          ? renderSvgThumbnail(fObj)
                          : isPsdExt
                            ? extractPsdThumbnail(fObj, false, true)
                            : extractEpsThumbnail(fObj, false, true);
                        renderPromise.then(thumb => {
                          if (thumb && !isPlaceholderVectorPreview(thumb)) {
                            setFiles(prev => prev.map(f => f.id === previewModalFile.id ? { ...f, previewUrl: thumb } : f));
                            const target = filesRef.current.find(f => f.id === previewModalFile.id);
                            if (target) target.previewUrl = thumb;
                          }
                        }).catch(() => {}).finally(() => {
                          setTimeout(() => previewRenderInFlightRef.current.delete(previewModalFile.id), 3000);
                        });
                      }
                      return (
                        <div className="flex flex-col items-center justify-center text-cyan-400 gap-3 p-8">
                          <RefreshCw size={36} className="animate-spin text-cyan-400" />
                          <span className="text-xs uppercase tracking-widest font-bold text-cyan-300">
                            {isPsdExt ? 'Rendering Photoshop PSD Preview...' : 'Rendering Vector Preview...'}
                          </span>
                          <span className="text-[10px] text-muted-foreground font-medium">High-definition artwork preview is loading</span>
                        </div>
                      );
                    }
                  }

                  return (
                    <div className="relative flex flex-col items-center justify-center max-h-[460px] max-w-full overflow-auto w-full custom-scrollbar">
                      <img 
                        src={previewSrc} 
                        alt={previewModalFile.filename} 
                        style={{ transform: `scale(${previewZoom})`, transformOrigin: 'center center', transition: 'transform 0.2s ease-out' }}
                        className="max-h-[440px] max-w-full rounded shadow-md object-contain select-none"
                        referrerPolicy="no-referrer"
                      />
                      {previewZoom !== 1 && (
                        <div className="absolute top-2 left-2 bg-black/80 backdrop-blur-xs text-white text-[10px] font-mono font-bold px-2 py-0.5 rounded border border-white/20 shadow-md z-10">
                          {Math.round(previewZoom * 100)}%
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Metadata Details Grid - Editable */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 md:col-span-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-1.5">
                      <FileText size={12} className="text-primary" />
                      TITLE :*
                    </label>
                    {previewModalFile.title && (
                      <button 
                        onClick={() => {
                          navigator.clipboard.writeText(previewModalFile.title);
                          showNotification("Title copied to clipboard!", "success");
                        }}
                        className="text-[9px] font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Copy size={10} /> Copy Title
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={previewModalFile.title || ''}
                    onChange={(e) => updateFile(previewModalFile.id, { title: e.target.value })}
                    placeholder="Enter stock title..."
                    className="w-full text-xs font-semibold text-foreground bg-muted/60 px-3 py-2 rounded border border-border focus:border-primary focus:outline-hidden"
                  />
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-1.5">
                      DESCRIPTION :*
                    </label>
                    {previewModalFile.description && (
                      <button 
                        onClick={() => {
                          navigator.clipboard.writeText(previewModalFile.description);
                          showNotification("Description copied to clipboard!", "success");
                        }}
                        className="text-[9px] font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Copy size={10} /> Copy
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={previewModalFile.description || ''}
                    onChange={(e) => updateFile(previewModalFile.id, { description: e.target.value })}
                    placeholder="Enter description..."
                    className="w-full text-xs text-foreground bg-muted/60 p-2.5 rounded border border-border focus:border-primary focus:outline-hidden leading-relaxed resize-none"
                  />
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-1.5">
                        <Tag size={12} className="text-primary" />
                        KEYWORDS :*
                      </label>
                      <span className="text-[10px] font-bold text-muted-foreground">
                        ({(previewModalFile.keywords || '').split(',').filter(Boolean).length} tags)
                      </span>
                    </div>
                    {previewModalFile.keywords && (
                      <button 
                        onClick={() => {
                          navigator.clipboard.writeText(previewModalFile.keywords);
                          showNotification("Keywords copied to clipboard!", "success");
                        }}
                        className="text-[9px] font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Copy size={10} /> Copy Keywords
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={previewModalFile.keywords || ''}
                    onChange={(e) => updateFile(previewModalFile.id, { keywords: e.target.value })}
                    placeholder="tag1, tag2, tag3..."
                    className="w-full text-xs text-foreground bg-muted/60 p-2.5 rounded border border-border focus:border-primary focus:outline-hidden leading-relaxed font-mono resize-none"
                  />
                  {previewModalFile.keywords && (
                    <div className="flex flex-wrap gap-1 pt-1 max-h-24 overflow-y-auto">
                      {(previewModalFile.keywords || '').split(',').map((k, i) => k.trim()).filter(Boolean).map((kw, i) => (
                        <span key={i} className="text-[10px] px-2 py-0.5 bg-background border border-border rounded text-foreground font-medium">
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Shutterstock Quick Contributor Helper */}
                <div className="md:col-span-2 p-2.5 rounded bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-amber-300">Shutterstock Match:</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-black/50 text-amber-200 border border-amber-500/30 font-semibold">
                      Category 1: <strong>{mapToShutterstockCategory(previewModalFile.category, previewModalFile.keywords, ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes((previewModalFile.fileType || previewModalFile.filename.split('.').pop() || '').toLowerCase()))}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const isVid = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes((previewModalFile.fileType || previewModalFile.filename.split('.').pop() || '').toLowerCase());
                        const cat = mapToShutterstockCategory(previewModalFile.category, previewModalFile.keywords, isVid);
                        const text = `Description: ${previewModalFile.description || previewModalFile.title}\nCategory 1: ${cat}\nKeywords: ${previewModalFile.keywords}`;
                        navigator.clipboard.writeText(text);
                        showNotification("✓ All Shutterstock fields copied!", "success");
                      }}
                      className="px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[10px] cursor-pointer transition-all flex items-center gap-1 active:scale-95 shadow-xs"
                      title="Copy Description, Category & Keywords for Shutterstock"
                    >
                      <Copy size={11} />
                      <span>Copy for Shutterstock</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3 bg-muted/40 border-t border-border flex items-center justify-between gap-2 flex-wrap">
              <div className="text-[10px] font-medium text-muted-foreground">
                Live metadata editing active. Changes are instantly saved.
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const ext = (previewModalFile.fileType || previewModalFile.filename.split('.').pop() || '').toLowerCase();
                    const isVid = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext);
                    const vid = previewVideoRef.current || (document.getElementById('active-preview-video') as HTMLVideoElement);
                    if (isVid && vid && vid.videoWidth > 0) {
                      handleCaptureVideoFrame(true);
                    } else {
                      regenerateSingleFile(previewModalFile.id);
                    }
                  }}
                  disabled={isGenerating || previewModalFile.status === 'generating'}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Sparkles size={13} />
                  <span>{previewModalFile.title ? 'Regenerate AI' : 'Generate AI'}</span>
                </button>
                <button
                  onClick={() => {
                    downloadWithMetadata(previewModalFile.id);
                  }}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold uppercase tracking-wider rounded transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
                  title="সরাসরি মূল ফাইলে মেটাডাটা সেভ ও নাম রিনেম করুন"
                >
                  <FolderCheck size={13} strokeWidth={2.5} />
                  Save In-Place
                </button>
                <button 
                  onClick={() => setPreviewModalFileId(null)} 
                  className="px-3 py-1.5 bg-secondary hover:bg-secondary/80 text-foreground text-xs font-bold uppercase tracking-wider rounded transition-all border border-border cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}





      {/* Extensions Full Screen Studio */}
      <ExtensionsModal
        isOpen={isExtensionsOpen}
        onClose={() => setIsExtensionsOpen(false)}
        initialTab={extensionInitialTab}
        workspaceFiles={files}
        fileObjects={fileObjects}
        apiConfig={apiConfig}
        activeKey={activeKey}
        activeModel={settings.aiModel}
        showNotification={showNotification}
        onOpenAdmin={() => setIsAdminModalOpen(true)}
        onAdminStatusChanged={refreshLicenseStatus}
      />

      {/* Multi-Provider API Key Manager Modal (Gemini, Groq, Mistral) */}
      <ManageKeysModal
        isOpen={isManageKeysOpen}
        onClose={() => setIsManageKeysOpen(false)}
        apiConfig={apiConfig}
        setApiConfig={setApiConfig}
        activeKey={activeKey}
        setActiveKey={setActiveKey}
        handleTestConnection={handleTestConnection}
        apiStatus={apiStatus}
        showNotification={showNotification}
        storageKey={STORAGE_KEY}
        settings={settings}
      />

      <ContactModal
        isOpen={isContactOpen}
        onClose={() => setIsContactOpen(false)}
        showNotification={showNotification}
        onOpenAdmin={() => setIsAdminModalOpen(true)}
      />

      {/* Dedicated Admin Login Modal Gate (Requires Username: SHAMIM & Password: 321) */}
      <AdminLoginModal
        isOpen={isAdminLoginOpen}
        onClose={() => setIsAdminLoginOpen(false)}
        onSuccess={() => {
          setIsAdminModalOpen(true);
          refreshLicenseStatus();
        }}
        showNotification={showNotification}
      />

      {/* Admin Panel Modal (License Generator, Socials, Admin Mode Toggle) */}
      <AdminPanelModal
        isOpen={isAdminModalOpen}
        onClose={() => setIsAdminModalOpen(false)}
        showNotification={showNotification}
        onStatusChanged={refreshLicenseStatus}
      />

      {/* License Gatekeeper Lock Screen - App is locked if not Admin and no valid key */}
      {!licenseStatus.isUnlocked && (
        <LicenseLockScreen
          licenseStatus={licenseStatus}
          onActivated={refreshLicenseStatus}
          showNotification={showNotification}
          onOpenAdmin={() => setIsAdminLoginOpen(true)}
        />
      )}

      <input 
        ref={fileInputRef}
        type="file" 
        id="file-upload" 
        multiple 
        accept=".jpg,.jpeg,.png,.webp,.tif,.tiff,.bmp,.gif,.heic,.avif,.psd,.psb,.eps,.ai,.svg,.mp4,.mov,.avi,.mkv,.webm,.m4v,.wmv"
        className="sr-only" 
        onChange={(e) => {
          const inputEl = e.currentTarget;
          const fileList = inputEl.files;
          if (fileList && fileList.length > 0) {
            const picked = Array.from(fileList);
            if (!folderName) {
              setFolderName(`${picked.length} Files`);
            }
            handleFilesAdded(picked);
          }
          try { inputEl.value = ''; } catch {}
        }}
      />
      <input 
        ref={folderInputRef}
        type="file" 
        id="folder-upload" 
        {...{ webkitdirectory: "", directory: "" }}
        multiple 
        className="sr-only" 
        onChange={(e) => {
          const inputEl = e.currentTarget;
          const fileList = inputEl.files;
          if (fileList && fileList.length > 0) {
            const allRaw = Array.from(fileList);
            const picked = allRaw.filter(f => {
              const rel = ((f as any).webkitRelativePath || '').replace(/\\/g, '/').toLowerCase();
              const lower = f.name.toLowerCase();
              return !(rel.includes('/jpg/') && (lower.endsWith('.jpg') || lower.endsWith('.jpeg')));
            });
            const firstRel = ((picked[0] as any)?.webkitRelativePath || (allRaw[0] as any)?.webkitRelativePath || '').replace(/\\/g, '/');
            const folder = firstRel.split('/')[0] || 'Selected Folder';
            setFolderName(folder);
            filesRef.current = [];
            fileObjectsRef.current = {};
            fileHandlesRef.current = {};
            setFiles([]);
            setFileObjects({});
            handleFilesAdded(picked.length > 0 ? picked : allRaw);
          }
          try { inputEl.value = ''; } catch {}
        }}
      />
      {notification && (
        <div
          className={cn(
            "fixed top-4 right-4 z-[400] max-w-md px-4 py-3 rounded-lg shadow-2xl border text-xs font-semibold flex items-center gap-2.5 backdrop-blur-md animate-in fade-in slide-in-from-top-2 duration-150",
            notification.type === 'success'
              ? "bg-emerald-950/95 border-emerald-500/60 text-emerald-100"
              : notification.type === 'error'
                ? "bg-rose-950/95 border-rose-500/60 text-rose-100"
                : "bg-slate-900/95 border-cyan-500/50 text-cyan-100"
          )}
        >
          <span className="flex-1 break-words">{notification.message}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="text-white/70 hover:text-white cursor-pointer shrink-0 px-1"
            aria-label="Dismiss notification"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );

}
