
import React, { useState, useEffect, useRef } from 'react';
import { Contact, Comment, CustomerStatus, UserProfile } from '../types';
import CompanyName from './CompanyName';
import CustomerMetricsView from './CustomerMetricsView';
import SalesReportTab from './SalesReportTab';
import CustomerSalesReportChat from './CustomerSalesReportChat';
import IncidentReportTab from './IncidentReportTab';
import SalesReturnTab from './SalesReturnTab';
import PurchaseHistoryTab from './PurchaseHistoryTab';
import InquiryHistoryTab from './InquiryHistoryTab';
import DiscountRequestModal from './DiscountRequestModal';
import AddContactModal from './AddContactModal';
import { 
  MoreHorizontal, Phone, Mail, Calendar, CheckSquare, FileText, 
  MessageSquare, Send, Star, Pencil, ChevronRight,
  Layout, Briefcase, Clock, CheckCircle, AlertTriangle, ShoppingBag, History, Smartphone, User, Users, DollarSign, MapPin, Cake, Building, TrendingUp, AlertCircle, Gift
} from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { updateContact } from '../services/customerDatabaseLocalApiService';
import { customerLedgerService } from '../services/customerLedgerService';
import { requestCustomerUpdate } from '../services/customerWorkflowLocalApiService';
import CustomerRequestsTab from './CustomerRequestsTab';
import PersonalCommentsTab from './PersonalCommentsTab';
import { hasActionPermission, isMasterUserAccount } from '../constants';
import { formatPreferredBrand } from '../constants/customerPreferredBrand';
import { normalizePriceGroup } from '../constants/pricingGroups';
import RecordImageLightbox from './RecordImageLightbox';
import { formatCurrency } from '../utils/formatUtils';
import { isVatApplicableToTransactionType, VAT_NOT_APPLICABLE_LABEL } from '../constants/customerVat';

interface ContactDetailsProps {
  contact: Contact;
  currentUser?: UserProfile | null;
  permissionPage?: string;
  showAgentSalesReportInOverview?: boolean;
  doNotCall?: boolean;
  doNotCallReason?: string;
  viewOnly?: boolean;
  allowDirectProspectEdit?: boolean;
  onSalesReportRead?: (contactId: string) => void;
  onClose: () => void;
  onUpdate: (updatedContact: Contact) => void;
}

const contactNumberKey = (number: string): string => {
  const digits = number.replace(/\D/g, '');
  return digits || number.trim().toLocaleLowerCase();
};

const splitContactNumbers = (values: unknown[]): string[] => {
  const seen = new Set<string>();
  return values.flatMap((value) => String(value || '').split(/[\/,;|]+/))
    .map((number) => number.trim())
    .filter((number) => {
      if (!number) return false;
      const key = contactNumberKey(number);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

const ContactDetails: React.FC<ContactDetailsProps> = ({ contact, currentUser, permissionPage = 'Customer Data', showAgentSalesReportInOverview = false, doNotCall = false, doNotCallReason = '', viewOnly = false, allowDirectProspectEdit = false, onSalesReportRead, onClose, onUpdate }) => {
  const [activeTab, setActiveTab] = useState('Overview');
  const [recordImageFailed, setRecordImageFailed] = useState(false);
  const [showFullRecordImage, setShowFullRecordImage] = useState(false);
  const [showRecordImageHoverPreview, setShowRecordImageHoverPreview] = useState(false);
  const [isClosingRecordImageHoverPreview, setIsClosingRecordImageHoverPreview] = useState(false);
  const suppressRecordImageHoverPreviewRef = useRef(false);
  const recordImageHoverCloseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const imagePullStartYRef = useRef<number | null>(null);
  const [newComment, setNewComment] = useState('');
  const [comments, setComments] = useState<Comment[]>(contact.comments || []);
  const [salesSummary, setSalesSummary] = useState<{
    contactId: string;
    lastMonth: number;
    currentMonth: number;
    vipLevel: 'regular' | 'silver' | 'gold';
    nextVipThreshold: number | null;
  } | null>(null);
  const [salesSummaryFailedContactId, setSalesSummaryFailedContactId] = useState<string | null>(null);
  const [isDiscountModalOpen, setIsDiscountModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const commentsEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isInitialMount = useRef(true);

  useEffect(() => () => {
    if (recordImageHoverCloseTimeoutRef.current) clearTimeout(recordImageHoverCloseTimeoutRef.current);
  }, []);

  useEffect(() => {
    // Auto-scroll to new comments
    commentsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [comments]);

  useEffect(() => {
    // Prevent auto-scroll on initial mount and ensure top position
    if (isInitialMount.current) {
      isInitialMount.current = false;
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
      return;
    }
    // Auto-scroll to new comments only for subsequent updates
    commentsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [comments]);

  const isOwner = isMasterUserAccount(currentUser);
  const canAdd = hasActionPermission(currentUser, 'can_add', 'Customer Data');
  const canEdit = hasActionPermission(currentUser, 'can_edit', permissionPage);

  useEffect(() => {
    if (!showAgentSalesReportInOverview) return;
    let isCurrent = true;
    void customerLedgerService.getLedger(contact.id, { reportType: 'summary', dateType: 'all' }).then((ledger) => {
      if (!isCurrent) return;
      const lastMonth = Number(ledger.metrics.last_month_sales || 0);
      const vipLevel = ['regular', 'silver', 'gold'].includes(String(ledger.metrics.vip_status).toLowerCase())
        ? String(ledger.metrics.vip_status).toLowerCase() as 'regular' | 'silver' | 'gold'
        : lastMonth >= ledger.metrics.vip_unlimited_discount_threshold
          ? 'gold'
          : lastMonth >= ledger.metrics.vip_one_time_discount_threshold ? 'silver' : 'regular';
      setSalesSummary({
        contactId: contact.id,
        lastMonth,
        currentMonth: Number(ledger.metrics.ledger_monthly_sales ?? ledger.metrics.monthly_sales ?? 0),
        vipLevel,
        // VIP standing is earned from last month's spend and applies this month.
        // Show this month's remaining spend to qualify for the next month, or
        // retain Gold when the customer is already at the highest spend tier.
        nextVipThreshold: vipLevel === 'regular'
          ? ledger.metrics.vip_one_time_discount_threshold
          : ledger.metrics.vip_unlimited_discount_threshold,
      });
      setSalesSummaryFailedContactId(null);
    }).catch((error: unknown) => {
      if (isCurrent) setSalesSummaryFailedContactId(contact.id);
      console.error('Unable to load customer header sales summary:', error);
    });
    return () => { isCurrent = false; };
  }, [contact.id, showAgentSalesReportInOverview]);

  const currentContactSalesSummary = salesSummary?.contactId === contact.id ? salesSummary : null;
  const currentContactSalesSummaryFailed = salesSummaryFailedContactId === contact.id;
  const vipTierLabel = currentContactSalesSummary?.vipLevel === 'gold' ? 'VIP Gold' : currentContactSalesSummary?.vipLevel === 'silver' ? 'VIP Silver' : 'Regular';
  const nextVipAmount = currentContactSalesSummary?.nextVipThreshold === null || !currentContactSalesSummary
    ? null
    : Math.max(0, currentContactSalesSummary.nextVipThreshold - currentContactSalesSummary.currentMonth);
  const vipProgressLabel = currentContactSalesSummary && nextVipAmount !== null
    ? nextVipAmount === 0
      ? currentContactSalesSummary.vipLevel === 'regular' ? 'VIP Silver secured for next month' : 'VIP Gold secured for next month'
      : currentContactSalesSummary.vipLevel === 'gold'
        ? `${formatCurrency(nextVipAmount)} this month to retain VIP Gold next month`
        : `${formatCurrency(nextVipAmount)} this month to qualify for ${currentContactSalesSummary.vipLevel === 'silver' ? 'VIP Gold' : 'VIP Silver'} next month`
    : null;

  const buildChangedFields = (previous: Contact, next: Omit<Contact, 'id'>) => {
    const changed: Record<string, { oldValue: unknown; newValue: unknown }> = {};
    (Object.keys(next) as Array<keyof typeof next>).forEach((key) => {
      const prevValue = previous[key];
      const nextValue = next[key];
      const normalize = (value: unknown) => {
        if (value === undefined) return null;
        if (typeof value === 'object' && value !== null) {
          try {
            return JSON.stringify(value);
          } catch {
            return value;
          }
        }
        return value;
      };
      if (normalize(prevValue) !== normalize(nextValue)) {
        changed[key] = { oldValue: prevValue ?? null, newValue: nextValue ?? null };
      }
    });
    return changed;
  };

  const handleSubmitContactEdit = async (data: Omit<Contact, 'id'>) => {
    if (!canEdit && !allowDirectProspectEdit) {
      throw new Error('You do not have permission to edit customer records.');
    }
    if (!currentUser?.id) {
      throw new Error('User not authenticated');
    }
    try {
      if (isOwner) {
        await updateContact(contact.id, data);
        const updated = { ...contact, ...data };
        onUpdate(updated);
        return updated;
      }
      const changedFields = buildChangedFields(contact, data);
      if (Object.keys(changedFields).length === 0) {
        return contact;
      }
      const changes = Object.fromEntries(Object.keys(changedFields).map(key => [key, data[key as keyof typeof data]]));
      if (allowDirectProspectEdit) {
        const editableChanges = Object.fromEntries(Object.entries(changes).filter(([key]) =>
          !['salesman', 'assignedAgent', 'assignedAgentId', 'team'].includes(key)
        ));
        if (Object.keys(editableChanges).length > 0) {
          await updateContact(contact.id, editableChanges, currentUser.id, { preserveExistingContactPersons: true });
          onUpdate({ ...contact, ...editableChanges });
        }
        return { ...contact, ...editableChanges };
      }
      await requestCustomerUpdate(contact.id, changes);
      return contact;
    } catch (error) {
      throw error;
    }
  };

  const handleAddComment = () => {
    if (!newComment.trim()) return;

    const comment: Comment = {
      id: Date.now().toString(),
      author: currentUser?.full_name || 'Unknown Agent', 
      role: currentUser?.role || 'Sales Agent',
      text: newComment,
      timestamp: 'Just now',
      avatar: currentUser?.avatar_url || 'https://i.pravatar.cc/150'
    };

    const updatedComments = [...comments, comment];
    setComments(updatedComments);
    onUpdate({ ...contact, comments: updatedComments });
    setNewComment('');
  };

  const getStatusColor = (status: CustomerStatus) => {
      // Safety guard in case Enum is undefined
      if (!CustomerStatus) return 'bg-slate-100 text-slate-600';
      
      switch(status) {
          case CustomerStatus.ACTIVE: return 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800';
          case CustomerStatus.INACTIVE: return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';
          case CustomerStatus.PROSPECTIVE: return 'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800';
          case CustomerStatus.BLACKLISTED: return 'bg-red-100 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800';
          default: return 'bg-slate-100 text-slate-600';
      }
  };
  
  const yearlySalesData = contact.salesByYear ? Object.entries(contact.salesByYear)
    .map(([year, amount]) => ({
      name: year,
      amount: amount
    }))
    .sort((a, b) => parseInt(a.name) - parseInt(b.name)) 
    : [];
  const normalizedPriceGroup = contact.priceGroup ? normalizePriceGroup(contact.priceGroup) : '';
  const primaryContactPerson = contact.contactPersons?.find((person) => person.enabled !== false) || contact.contactPersons?.[0];
  const contactHeaderName = primaryContactPerson?.name && primaryContactPerson.name !== 'N/A'
    ? primaryContactPerson.name
    : 'No Contact Person';
  const contactHeaderNumbers = splitContactNumbers([
    primaryContactPerson?.mobile,
    primaryContactPerson?.telephone,
    contact.mobile,
    contact.phone,
  ]);
  const contactPersonDetails = (contact.contactPersons || []).map((person) => {
    const mobileNumbers = splitContactNumbers([person.mobile]);
    const mobileSet = new Set(mobileNumbers.map(contactNumberKey));
    const telephoneNumbers = splitContactNumbers([person.telephone]).filter((number) => !mobileSet.has(contactNumberKey(number)));
    return { person, mobileNumbers, telephoneNumbers };
  });
  const contactLocation = [contact.province, contact.city].map((value) => String(value || '').trim()).filter(Boolean).join(', ');

  const openFullRecordImage = () => {
    if (recordImageHoverCloseTimeoutRef.current) clearTimeout(recordImageHoverCloseTimeoutRef.current);
    recordImageHoverCloseTimeoutRef.current = null;
    suppressRecordImageHoverPreviewRef.current = true;
    setIsClosingRecordImageHoverPreview(false);
    setShowRecordImageHoverPreview(false);
    setShowFullRecordImage(true);
  };

  const closeFullRecordImage = () => {
    if (recordImageHoverCloseTimeoutRef.current) clearTimeout(recordImageHoverCloseTimeoutRef.current);
    recordImageHoverCloseTimeoutRef.current = null;
    suppressRecordImageHoverPreviewRef.current = true;
    setIsClosingRecordImageHoverPreview(false);
    setShowRecordImageHoverPreview(false);
    setShowFullRecordImage(false);
  };

  const closeRecordImageHoverPreview = () => {
    suppressRecordImageHoverPreviewRef.current = false;
    if (!showRecordImageHoverPreview) return;
    if (recordImageHoverCloseTimeoutRef.current) clearTimeout(recordImageHoverCloseTimeoutRef.current);
    setIsClosingRecordImageHoverPreview(true);
    recordImageHoverCloseTimeoutRef.current = setTimeout(() => {
      setShowRecordImageHoverPreview(false);
      setIsClosingRecordImageHoverPreview(false);
      recordImageHoverCloseTimeoutRef.current = null;
    }, 150);
  };

  const openRecordImageHoverPreview = () => {
    if (suppressRecordImageHoverPreviewRef.current) return;
    if (recordImageHoverCloseTimeoutRef.current) clearTimeout(recordImageHoverCloseTimeoutRef.current);
    recordImageHoverCloseTimeoutRef.current = null;
    setIsClosingRecordImageHoverPreview(false);
    setShowRecordImageHoverPreview(true);
  };

  useEffect(() => {
    setRecordImageFailed(false);
  }, [contact.recordImage]);

  const tabs = [
    { id: 'Overview', label: 'Overview', icon: Layout },
    { id: 'Metrics', label: 'Metrics', icon: TrendingUp },
    { id: 'SalesReports', label: 'Sales Reports', icon: FileText },
    { id: 'PurchaseHistory', label: 'Purchase History', icon: ShoppingBag },
    { id: 'InquiryHistory', label: 'Inquiries', icon: AlertCircle },
    { id: 'IncidentReports', label: 'Incidents', icon: AlertTriangle },
    { id: 'Requests', label: 'Requests', icon: CheckSquare },
    { id: 'SalesReturns', label: 'Returns', icon: ShoppingBag }
  ];

  return (
    <div
      ref={scrollContainerRef}
      className="h-full bg-slate-50 dark:bg-slate-950 overflow-y-auto pb-20 animate-fadeIn relative z-30"
      onTouchStart={(event) => {
        imagePullStartYRef.current = event.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(event) => {
        const startY = imagePullStartYRef.current;
        imagePullStartYRef.current = null;
        const endY = event.changedTouches[0]?.clientY;
        if (startY !== null && endY !== undefined && endY - startY > 96 && scrollContainerRef.current?.scrollTop === 0 && contact.recordImage && !recordImageFailed) {
          openFullRecordImage();
        }
      }}
    >
      {/* Top Navigation / Header Back */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex justify-between items-center shadow-sm">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 hover:text-brand-blue dark:hover:text-brand-blue cursor-pointer transition-colors" onClick={onClose}>
              <ChevronRight className="w-5 h-5 rotate-180" />
              <span className="font-medium text-sm">Back to Customer Database</span>
          </div>
          <div className="flex items-center gap-3">
               {canAdd && <button
                onClick={() => setIsDiscountModalOpen(true)}
                className="flex items-center gap-2 px-3 py-2 bg-yellow-100 hover:bg-yellow-200 dark:bg-yellow-900/30 dark:hover:bg-yellow-900/50 text-yellow-700 dark:text-yellow-300 rounded-lg text-sm font-bold transition-colors"
               >
                   <Gift className="w-4 h-4" />
                   Request Discount
               </button>}
               {canEdit && !allowDirectProspectEdit && <button
                onClick={() => setIsEditModalOpen(true)}
                className="flex items-center gap-2 px-3 py-2 bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 rounded-lg text-sm font-bold transition-colors"
               >
                   <Pencil className="w-4 h-4" />
                   {isOwner ? 'Edit Details' : 'Request Update'}
               </button>}

               <button className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-400 transition-colors">
                   <Star className="w-5 h-5" />
               </button>
               <button className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-400 transition-colors">
                   <MoreHorizontal className="w-5 h-5" />
               </button>
          </div>
      </div>

      {/* Profile Header Card */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="relative h-[172px] bg-gradient-to-r from-slate-700 via-brand-blue to-blue-500 sm:h-[230px]">
              {contact.recordImage && !recordImageFailed ? (
                  <button
                    type="button"
                    className={showRecordImageHoverPreview
                      ? `pointer-events-none fixed inset-0 z-[2000] flex h-screen w-screen items-center justify-center bg-slate-950/90 p-3 sm:p-8 ${isClosingRecordImageHoverPreview
                        ? 'pointer-events-none cursor-zoom-in opacity-0 transition-opacity duration-150 ease-out'
                        : 'cursor-zoom-out animate-[james-modal-in_180ms_ease-out]'}`
                      : 'h-full w-full cursor-zoom-in'}
                    aria-label="View full customer image"
                    onClick={openFullRecordImage}
                    onMouseEnter={openRecordImageHoverPreview}
                    onMouseLeave={closeRecordImageHoverPreview}
                  >
                    <img
                      src={contact.recordImage}
                      alt={`${contact.company || contact.name || 'Customer'} cover photo`}
                      className={showRecordImageHoverPreview
                        ? 'pointer-events-auto h-auto w-auto max-h-[92vh] max-w-[94vw] cursor-zoom-out object-contain'
                        : 'h-full w-full object-cover object-center'}
                      onMouseEnter={showRecordImageHoverPreview ? openRecordImageHoverPreview : undefined}
                      onMouseLeave={showRecordImageHoverPreview ? closeRecordImageHoverPreview : undefined}
                      onError={() => setRecordImageFailed(true)}
                    />
                  </button>
              ) : (
                  <div className="flex h-full items-center justify-center px-5 text-center sm:px-8" aria-label={`Company photo placeholder for ${contact.company || contact.name || 'Customer'}`}>
                    <span className="max-w-5xl text-2xl font-bold leading-tight text-white/90 drop-shadow-md [overflow-wrap:anywhere] sm:text-4xl md:text-5xl">
                      {contact.company || contact.name || 'Customer'}
                    </span>
                  </div>
              )}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/45 to-transparent" aria-hidden="true" />
      </div>
      <RecordImageLightbox src={contact.recordImage || ''} alt={`${contact.company || contact.name || 'Customer'} full image`} isOpen={showFullRecordImage} onOpen={() => setShowFullRecordImage(true)} onClose={closeFullRecordImage} />
      <div className="px-4 py-5 sm:px-8 sm:py-6">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
              <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-3 mb-1">
                          <h1 className="text-2xl font-bold text-slate-800 dark:text-white">
                              <CompanyName 
                                name={contact.company} 
                                pastName={contact.pastName}
                                entity={contact}
                                className="inline-flex flex-wrap items-baseline gap-2"
                                formerNameClassName="text-base text-slate-400 font-medium"
                                formerLabel="Formerly:"
                              />
                          </h1>
                          {doNotCall && (
                            <span role="status" aria-label={`${contact.company} Do Not Call`} className="inline-flex max-w-full whitespace-normal break-words rounded bg-red-100 px-2.5 py-1 text-xs font-extrabold uppercase text-red-800">
                              Do Not Call{doNotCallReason ? `: ${doNotCallReason}` : ''}
                            </span>
                          )}
                          {allowDirectProspectEdit && !viewOnly && (
                            <button
                              type="button"
                              onClick={() => setIsEditModalOpen(true)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 transition hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit details
                            </button>
                          )}
                          <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${getStatusColor(contact.status)} uppercase tracking-wide`}>
                              {contact.status}
                          </span>
                           {contact.isHidden && <span className="bg-slate-800 text-white px-2 py-0.5 rounded text-[10px]">HIDDEN</span>}
                      </div>
                      <div aria-label="Customer contact details" className="mt-3 grid w-full max-w-5xl grid-cols-1 gap-2 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                          <div className="flex min-w-0 items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/60">
                              <User className="mt-0.5 h-4 w-4 shrink-0 text-brand-blue" />
                              <div className="min-w-0">
                                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Contact Person</p>
                                  <p className="break-words text-sm font-semibold text-slate-800 dark:text-slate-100">{contactHeaderName}</p>
                              </div>
                          </div>
                          <div className="flex min-w-0 items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/60">
                              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-brand-blue" />
                              <div className="min-w-0">
                                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Contact Number</p>
                                  {contactHeaderNumbers.length > 0 ? (
                                      <ul className="mt-1 flex flex-wrap items-start gap-1.5" aria-label="Contact numbers">
                                          {contactHeaderNumbers.map((number, index) => (
                                              <li key={`${number}-${index}`} className="inline-flex max-w-full items-center overflow-x-auto whitespace-nowrap rounded-md bg-white px-2 py-1 font-mono text-xs font-semibold tabular-nums text-slate-800 dark:bg-slate-900/70 dark:text-slate-100">
                                                  <span className="mr-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">{index + 1}.</span>
                                                  {number}
                                              </li>
                                          ))}
                                      </ul>
                                  ) : (
                                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">No Contact Number</p>
                                  )}
                              </div>
                          </div>
                      </div>
                      {contactLocation && (
                          <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <MapPin className="h-3.5 w-3.5" />{contactLocation}
                          </p>
                      )}
                      
                      <div className="flex flex-wrap items-center gap-4 text-sm text-slate-400 dark:text-slate-500 mt-3">
                          <span className="flex items-center gap-1.5" title="Assigned Agent">
                              <User className="w-4 h-4 text-brand-blue" /> 
                              <span className="font-medium text-slate-600 dark:text-slate-300">{contact.salesman || 'Unassigned'}</span>
                          </span>
                          <span className="w-1 h-1 rounded-full bg-slate-300 dark:bg-slate-600"></span>
                          <span className="flex items-center gap-1.5 font-mono">TIN: {contact.tin || 'N/A'}</span>
                          <span className="w-1 h-1 rounded-full bg-slate-300 dark:bg-slate-600"></span>
                          <span className="flex items-center gap-1.5 font-bold">Price Group: <span className="text-brand-blue">{normalizedPriceGroup || 'N/A'}</span></span>
                          <span className="w-1 h-1 rounded-full bg-slate-300 dark:bg-slate-600"></span>
                          <span className="flex items-center gap-1.5 font-bold">Preferred Brand: <span className="text-brand-blue">{formatPreferredBrand(contact.preferredBrand)}</span></span>
                      </div>
                  </div>

              <div className="flex flex-col items-end gap-2">
                  <div className="text-right">
                      <p className="text-xs text-slate-400 dark:text-slate-500 uppercase font-bold tracking-wider">Current Balance</p>
                      <p className={`text-3xl font-bold ${contact.balance && contact.balance > 0 ? 'text-rose-600' : 'text-slate-800 dark:text-white'}`}>
                          ₱{(contact.balance || 0).toLocaleString()}
                      </p>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                       <div className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 px-3 py-1 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700">
                           Debt: {contact.debtType || 'Unknown'}
                       </div>
                       <div className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 px-3 py-1 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700">
                           Terms: {contact.terms || 'N/A'}
                       </div>
                  </div>
              </div>
          </div>
          {showAgentSalesReportInOverview && (
            <div aria-label="Customer sales summary" className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <section className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/60">
                <h2 className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Last Month Purchases</h2>
                <p className="mt-1 break-words text-base font-bold tabular-nums text-slate-900 dark:text-white">
                  {currentContactSalesSummary ? formatCurrency(currentContactSalesSummary.lastMonth) : currentContactSalesSummaryFailed ? 'Unavailable' : 'Loading…'}
                </p>
              </section>
              <section className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/60">
                <h2 className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">VIP Membership</h2>
                <p className="mt-1 break-words text-base font-bold text-slate-900 dark:text-white">{currentContactSalesSummary ? vipTierLabel : currentContactSalesSummaryFailed ? 'Unavailable' : 'Loading…'}</p>
                <p className="mt-0.5 break-words text-xs text-slate-600 dark:text-slate-300">
                  {currentContactSalesSummary
                    ? vipProgressLabel
                    : currentContactSalesSummaryFailed ? 'Unable to load ledger totals' : 'Checking qualification'}
                </p>
              </section>
              <section className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/60">
                <h2 className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Current Month Sales · Ledger</h2>
                <p className="mt-1 break-words text-base font-bold tabular-nums text-slate-900 dark:text-white">
                  {currentContactSalesSummary ? formatCurrency(currentContactSalesSummary.currentMonth) : currentContactSalesSummaryFailed ? 'Unavailable' : 'Loading…'}
                </p>
              </section>
            </div>
          )}
          </div>
      </div>

      {/* Tab Navigation */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-8 overflow-x-auto">
        <div className="flex gap-1">
          {tabs.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-3 border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'border-brand-blue text-brand-blue font-bold'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      <div>
        {/* Overview Tab */}
        {activeTab === 'Overview' && (
          <div className="p-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
              
              {/* LEFT COLUMN: Customer Intelligence */}
              <div className="lg:col-span-4 space-y-6">
                  
                  {/* Dealership Info */}
                  <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-5">
                      <div className="flex items-center gap-2 mb-4 border-b border-slate-100 dark:border-slate-700 pb-3">
                          <Briefcase className="w-5 h-5 text-brand-blue dark:text-blue-400" />
                          <h3 className="font-bold text-slate-800 dark:text-white">Dealership & Terms</h3>
                      </div>
                      <div className="space-y-3 text-sm">
                          <div className="flex justify-between">
                              <span className="text-slate-500">Business Line</span>
                              <span className="font-medium text-slate-700 dark:text-slate-200">{contact.businessLine || 'N/A'}</span>
                          </div>
                           <div className="flex justify-between">
                              <span className="text-slate-500">VAT Type</span>
                              <span className="font-medium text-slate-700 dark:text-slate-200">{isVatApplicableToTransactionType(contact.transactionType) ? `${contact.vatType} (${contact.vatPercentage}%)` : VAT_NOT_APPLICABLE_LABEL}</span>
                          </div>
                          <div className="flex justify-between">
                              <span className="text-slate-500">Since</span>
                              <span className="font-medium text-slate-700 dark:text-slate-200">{contact.dealershipSince || '—'}</span>
                          </div>
                          <div className="flex justify-between">
                              <span className="text-slate-500">Credit Limit</span>
                              <span className="font-medium text-slate-700 dark:text-slate-200">{contact.creditLimit ? `₱${contact.creditLimit.toLocaleString()}` : '0'}</span>
                          </div>
                           <div className="flex justify-between">
                              <span className="text-slate-500">Quota</span>
                              <span className="font-medium text-slate-700 dark:text-slate-200">{contact.dealershipQuota ? `₱${contact.dealershipQuota.toLocaleString()}` : '0'}</span>
                          </div>
                      </div>
                  </div>

                   {/* Addresses */}
                   <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-5">
                      <div className="flex items-center gap-2 mb-4 border-b border-slate-100 dark:border-slate-700 pb-3">
                          <MapPin className="w-5 h-5 text-brand-blue dark:text-blue-400" />
                          <h3 className="font-bold text-slate-800 dark:text-white">Locations</h3>
                      </div>
                      <div className="space-y-4 text-sm">
                          <div>
                              <p className="text-xs font-bold text-slate-400 uppercase mb-1">Official Address</p>
                              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                                {contact.address}, {contact.province}, {contact.city}
                              </p>
                          </div>
                           <div>
                              <p className="text-xs font-bold text-slate-400 uppercase mb-1">Delivery Address</p>
                              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                                {contact.deliveryAddress || 'Same as above'}
                              </p>
                          </div>
                      </div>
                  </div>

                  {/* Contact Persons */}
                  <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm p-5">
                       <div className="flex items-center gap-2 mb-4 border-b border-slate-100 dark:border-slate-700 pb-3">
                          <Users className="w-5 h-5 text-brand-blue dark:text-blue-400" />
                          <h3 className="font-bold text-slate-800 dark:text-white">Contact Persons</h3>
                      </div>
                      <div className="space-y-4">
                          {contactPersonDetails.length > 0 ? (
                              contactPersonDetails.map(({ person, mobileNumbers, telephoneNumbers }, idx) => (
                                 <div key={idx} className="bg-slate-50 dark:bg-slate-800/50 rounded-lg p-3 border border-slate-100 dark:border-slate-700">
                                     <div className="flex flex-wrap items-center gap-2 mb-1">
                                         <span className="min-w-0 break-words font-bold text-slate-700 dark:text-slate-200 text-sm">{person.name}</span>
                                         <span className="break-words text-[10px] bg-slate-200 dark:bg-slate-700 px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-300">{person.position}</span>
                                     </div>
                                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                                         {mobileNumbers.map((number, numberIndex) => <span key={`mobile-${number}`} className="inline-flex max-w-full items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-md bg-white px-2 py-1 font-mono tabular-nums dark:bg-slate-900/70"><Smartphone className="w-3 h-3 shrink-0" /><span className="shrink-0 font-sans font-medium">M{numberIndex + 1}:</span><span>{number}</span></span>)}
                                         {telephoneNumbers.map((number, numberIndex) => <span key={`telephone-${number}`} className="inline-flex max-w-full items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-md bg-white px-2 py-1 font-mono tabular-nums dark:bg-slate-900/70"><Phone className="w-3 h-3 shrink-0" /><span className="shrink-0 font-sans font-medium">T{numberIndex + 1}:</span><span>{number}</span></span>)}
                                         {person.email && <div className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]"><Mail className="w-3 h-3 shrink-0" /> {person.email}</div>}
                                         {person.birthday && <div className="flex items-center gap-2 whitespace-nowrap"><Cake className="w-3 h-3 shrink-0" /> {person.birthday}</div>}
                                     </div>
                                 </div>
                              ))
                          ) : (
                              <p className="text-sm text-slate-400 italic">No contact persons listed.</p>
                          )}
                      </div>
                  </div>

              </div>

              {/* CENTER/RIGHT: Timeline, Sales, Comments */}
              <div className="lg:col-span-8 space-y-6">
                  
                  {/* Sales History Chart */}
                  {yearlySalesData.length > 0 && (
                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden p-5">
                        <h3 className="font-bold text-slate-800 dark:text-white mb-4">Sales Performance (Yearly)</h3>
                        <div className="h-64 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={yearlySalesData}>
                                    <defs>
                                        <linearGradient id="colorAmount" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#0F5298" stopOpacity={0.2}/>
                                        <stop offset="95%" stopColor="#0F5298" stopOpacity={0}/>
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#475569" opacity={0.1} />
                                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={10} axisLine={false} tickLine={false} />
                                    <YAxis stroke="#94a3b8" fontSize={10} axisLine={false} tickLine={false} tickFormatter={(val) => `${val/1000}k`} />
                                    <Tooltip 
                                        contentStyle={{ backgroundColor: '#121212', borderRadius: '8px', border: 'none', color: '#f8fafc' }}
                                        formatter={(value: number) => [`₱${value.toLocaleString()}`, 'Sales']}
                                    />
                                    <Area type="monotone" dataKey="amount" stroke="#0F5298" fillOpacity={1} fill="url(#colorAmount)" />
                                </AreaChart>
                            </ResponsiveContainer>
                        </div>
                    </div>
                  )}
                  
                  {showAgentSalesReportInOverview ? (
                    <CustomerSalesReportChat
                      contactId={contact.id}
                      currentUser={currentUser || null}
                      viewOnly={viewOnly}
                      onConversationRead={onSalesReportRead}
                      className="min-h-[400px] w-full"
                    />
                  ) : (
                  /* Comments Section */
                  <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col min-h-[400px]">
                      <div className="p-4 border-b border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 rounded-t-xl">
                          <div className="flex items-center gap-2 text-slate-800 dark:text-white font-bold">
                              <MessageSquare className="w-5 h-5 text-brand-blue" />
                              <h3>Comments & Notes</h3>
                          </div>
                      </div>
                      
                      <div className="flex-1 p-4 space-y-5">
                          {contact.comment && (
                              <div className="bg-yellow-50 dark:bg-yellow-900/10 border border-yellow-100 dark:border-yellow-900/20 p-3 rounded-lg text-sm text-yellow-800 dark:text-yellow-200 mb-4">
                                  <span className="font-bold">Important Note:</span> {contact.comment}
                              </div>
                          )}

                          {comments.length === 0 ? (
                              <div className="flex min-h-48 flex-col items-center justify-center text-slate-400 text-sm">
                                  <MessageSquare className="w-10 h-10 mb-2 opacity-20" />
                                  <p>No comments yet.</p>
                              </div>
                          ) : (
                              comments.map((comment) => {
                                  // If the logged in user matches the author or if it's explicitly labeled 'Owner' and the current user is Owner
                                  const isMe = currentUser && comment.author === currentUser.full_name;
                                  return (
                                      <div key={comment.id} className={`flex gap-3 ${isMe ? 'flex-row-reverse' : ''}`}>
                                          <div className="flex-shrink-0">
                                               <img 
                                                  src={comment.avatar || "https://i.pravatar.cc/150"} 
                                                  className={`w-8 h-8 rounded-full border-2 ${isMe ? 'border-brand-blue' : 'border-slate-200 dark:border-slate-600'}`} 
                                                  alt={comment.author} 
                                              />
                                          </div>
                                          <div className={`flex flex-col max-w-[85%] ${isMe ? 'items-end' : 'items-start'}`}>
                                              <div className="flex items-center gap-2 mb-1">
                                                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">{comment.author}</span>
                                                  <span className={`text-[10px] px-1.5 py-0.5 rounded ${isMe || comment.role === 'Owner' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400'}`}>
                                                      {comment.role}
                                                  </span>
                                              </div>
                                              <div className={`p-3 rounded-2xl text-sm shadow-sm ${
                                                  isMe 
                                                  ? 'bg-brand-blue text-white rounded-tr-none' 
                                                  : 'bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 rounded-tl-none'
                                              }`}>
                                                  {comment.text}
                                              </div>
                                              <span className="text-[10px] text-slate-400 mt-1">{comment.timestamp}</span>
                                          </div>
                                      </div>
                                  );
                              })
                          )}
                          <div ref={commentsEndRef} />
                      </div>

                      <div className="p-3 border-t border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 rounded-b-xl">
                          <div className="relative">
                              <input
                                  type="text"
                                  value={newComment}
                                  onChange={(e) => setNewComment(e.target.value)}
                                  onKeyPress={(e) => e.key === 'Enter' && handleAddComment()}
                                  placeholder="Add a private note..."
                                  className="w-full bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg pl-4 pr-12 py-3 text-sm focus:outline-none focus:border-brand-blue focus:ring-1 focus:ring-brand-blue transition-all shadow-sm text-slate-800 dark:text-white placeholder-slate-400 dark:placeholder-slate-500"
                              />
                              <button 
                                  onClick={handleAddComment}
                                  className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md transition-colors ${newComment.trim() ? 'bg-brand-blue text-white' : 'text-slate-300 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-600'}`}
                              >
                                  <Send className="w-4 h-4" />
                              </button>
                          </div>
                      </div>
                  </div>
                  )}
              </div>
          </div>
        )}

        {/* Metrics Tab */}
        {activeTab === 'Metrics' && <CustomerMetricsView contactId={contact.id} />}

        {/* Sales Reports Tab */}
        {activeTab === 'SalesReports' && <SalesReportTab contactId={contact.id} customerName={contact.company} currentUserId={currentUser?.id} />}

        {/* Purchase History Tab */}
        {activeTab === 'PurchaseHistory' && <PurchaseHistoryTab contactId={contact.id} />}

        {activeTab === 'Requests' && <CustomerRequestsTab contactId={contact.id} contact={contact} currentUser={currentUser || null} permissionPage={permissionPage} />}

        {/* Inquiry History Tab */}
        {activeTab === 'InquiryHistory' && <InquiryHistoryTab contactId={contact.id} />}

        {/* Incident Reports Tab */}
        {activeTab === 'IncidentReports' && <IncidentReportTab contactId={contact.id} currentUser={currentUser} customerName={contact.company || contact.name} />}

        {/* Sales Returns Tab */}
        {activeTab === 'SalesReturns' && <SalesReturnTab contactId={contact.id} currentUserId={currentUser?.id} />}

        {/* Personal Comments Tab */}
        {activeTab === 'PersonalComments' && (
          <PersonalCommentsTab 
            contactId={contact.id} 
            currentUserId={currentUser?.id}
            currentUserName={currentUser?.full_name}
            currentUserAvatar={currentUser?.avatar_url}
          />
        )}
      </div>

      {/* Modals */}

      <DiscountRequestModal
        contactId={contact.id}
        isOpen={isDiscountModalOpen}
        onClose={() => setIsDiscountModalOpen(false)}
      />

      <AddContactModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        onSubmit={handleSubmitContactEdit}
        mode="edit"
        initialData={contact}
        preventContactPersonRemoval={allowDirectProspectEdit}
        restrictProspectStatus={allowDirectProspectEdit}
        enableToasts
        toastOverrides={{
          success: isOwner || allowDirectProspectEdit
            ? {
                title: 'Customer updated',
                description: 'Customer information has been updated successfully.',
                durationMs: 4000,
              }
            : {
                title: 'Update request submitted',
                description: 'Customer update request has been submitted for approval.',
                durationMs: 4000,
              },
        }}
      />
    </div>
  );
};

export default ContactDetails;
