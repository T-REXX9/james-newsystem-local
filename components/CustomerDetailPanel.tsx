import { CUSTOMER_UPDATED_EVENT } from '../utils/customerWorkflowEvents';
import React, { useState, useEffect } from 'react';
import {
    Building2, User, Phone, Mail, MapPin, Calendar, CreditCard,
    TrendingUp, AlertCircle, ShoppingBag, MessageSquare, RotateCcw,
    FileText, DollarSign, Activity, Clock, UserCog, Save, X as XIcon, Pencil, Trash2, Star
} from 'lucide-react';
import { Contact, CustomerStatus, UserProfile } from '../types';
import { fetchContactById, fetchCustomerTerms, fetchSalesAgents, setCustomerStarred, updateContact } from '../services/customerDatabaseLocalApiService';
import { buildYearlySales, customerLedgerService, ledgerRowsToContactTransactions } from '../services/customerLedgerService';
import CustomerHistoryTab from './CustomerHistoryTab';
import CustomerRequestsTab from './CustomerRequestsTab';
import { getLocalAuthSession } from '../services/localAuthService';
import CompanyName from './CompanyName';
import { toast } from 'sonner';
import { normalizePriceGroup } from '../constants/pricingGroups';
import { isMasterUserAccount } from '../constants';
import { formatPreferredBrand } from '../constants/customerPreferredBrand';
import { formatCurrency, formatCustomerSince, formatDate as formatSystemDate } from '../utils/formatUtils';
import CallCustomerButton from './CallCustomerButton';
import CustomerCallHistoryCard from './CustomerCallHistoryCard';
import IncidentReportTab from './IncidentReportTab';
import CustomerFacebookProfiles from './CustomerFacebookProfiles';
import CustomerYearlySales from './CustomerYearlySales';
import CustomerSalesReportChat from './CustomerSalesReportChat';
import RecordImageLightbox from './RecordImageLightbox';
import { isVatApplicableToTransactionType, VAT_NOT_APPLICABLE_LABEL } from '../constants/customerVat';

interface CustomerDetailPanelProps {
    contactId: string;
    initialData?: Contact;
    onClose: () => void;
    onUpdate: (updated: Contact) => void;
    onEditContact?: (contact: Contact) => void;
    onDeleteCustomer?: () => void;
    currentUser?: UserProfile | null;
    initialConversationType?: string;
    initialActivityRef?: string;
    /** Deep link (Staff Activity): tab to open, e.g. 'profile' or 'financials'. */
    initialDetailTab?: string;
}

const LINKABLE_PANEL_TABS = ['overview', 'history', 'calls', 'inquiries', 'incidents', 'returns', 'financials', 'profile', 'sales-report'] as const;

interface CustomerTermsRow {
    id: string;
    since: string;
    classCode: string;
    quota: number;
    terms: string;
    status?: string;
}

export const formatLastPurchaseForDisplay = (lastPurchaseDate: string | null | undefined): string =>
    lastPurchaseDate || 'Never';

export const getPrimaryContactSummary = (contact: Contact): { name: string; number: string } => {
    const primaryContact = contact.contactPersons?.find((person) => person.enabled !== false) || contact.contactPersons?.[0];
    return {
        name: primaryContact?.name || contact.name || 'No Contact Person',
        number: primaryContact?.mobile || primaryContact?.telephone || contact.mobile || contact.phone || '',
    };
};

// Transaction Icon Helper
const getTransactionIcon = (type: string) => {
    switch (type) {
        case 'invoice': return <FileText className="w-4 h-4 text-brand-blue" />;
        case 'order_slip': return <FileText className="w-4 h-4 text-purple-500" />;
        case 'sales_order': return <ShoppingBag className="w-4 h-4 text-emerald-500" />;
        case 'sales_inquiry': return <MessageSquare className="w-4 h-4 text-amber-500" />;
        case 'purchase_history': return <ShoppingBag className="w-4 h-4 text-slate-500" />;
        default: return <Activity className="w-4 h-4 text-slate-400" />;
    }
};

const CustomerDetailPanel: React.FC<CustomerDetailPanelProps> = ({
    contactId,
    initialData,
    onClose,
    onUpdate,
    onEditContact,
    onDeleteCustomer,
    currentUser,
    initialConversationType,
    initialActivityRef,
    initialDetailTab,
}) => {
    const [activeTab, setActiveTab] = useState<'overview' | 'history' | 'calls' | 'inquiries' | 'incidents' | 'returns' | 'financials' | 'profile' | 'sales-report'>('overview');
    const [transactions, setTransactions] = useState<any[]>([]);
    const [metrics, setMetrics] = useState<any>(null);
    const [ledgerSalesRows, setLedgerSalesRows] = useState<Parameters<typeof buildYearlySales>[0]>([]);
    const [ledgerError, setLedgerError] = useState('');
    const [terms, setTerms] = useState<CustomerTermsRow[]>([]);
    const [loading, setLoading] = useState(false);
    const [contact, setContact] = useState<Contact | undefined>(initialData);
    const [salesAgents, setSalesAgents] = useState<UserProfile[]>([]);
    const [isEditingSalesAgent, setIsEditingSalesAgent] = useState(false);
    const [selectedSalesAgent, setSelectedSalesAgent] = useState<string>('');
    const [isSaving, setIsSaving] = useState(false);
    const [recordImageFailed, setRecordImageFailed] = useState(false);
    const [showFullRecordImage, setShowFullRecordImage] = useState(false);
    const [isSavingStar, setIsSavingStar] = useState(false);

    useEffect(() => {
        if (initialConversationType === 'agent_sales_report') setActiveTab('sales-report');
    }, [initialConversationType, contactId]);

    useEffect(() => {
        const tab = LINKABLE_PANEL_TABS.find((candidate) => candidate === initialDetailTab);
        if (tab) setActiveTab(tab);
    }, [initialDetailTab, contactId]);

    useEffect(() => {
        setRecordImageFailed(false);
    }, [contact?.recordImage]);

    const [revision, setRevision] = useState(0);
    useEffect(() => {
        const refresh = (event: Event) => {
            if ((event as CustomEvent<{ contactId: string }>).detail.contactId === contactId) setRevision(n => n + 1);
        };
        window.addEventListener(CUSTOMER_UPDATED_EVENT, refresh);
        return () => window.removeEventListener(CUSTOMER_UPDATED_EVENT, refresh);
    }, [contactId]);

    // Sync prop data
    useEffect(() => {
        setContact((previous) => {
            // A list refresh passes the bare list row, which has no contact persons
            // and only the first delivery address. Keep the loaded detail for them.
            if (
                !initialData
                || !previous
                || previous.id !== initialData.id
                || (initialData.contactPersons?.length ?? 0) > 0
                || (previous.contactPersons?.length ?? 0) === 0
            ) {
                return initialData;
            }
            return {
                ...initialData,
                contactPersons: previous.contactPersons,
                deliveryAddresses: previous.deliveryAddresses,
                name: previous.name,
                title: previous.title,
                email: previous.email,
                phone: previous.phone,
                mobile: previous.mobile,
            };
        });
        setSelectedSalesAgent(initialData?.assignedAgentId || '');
    }, [initialData]);

    // Fetch Deep Data
    useEffect(() => {
        if (!contactId) return;

        const loadData = async () => {
            setLoading(true);
            setLedgerError('');
            try {
                const [detail, ledger, customerTerms, agents] = await Promise.all([
                    fetchContactById(contactId),
                    customerLedgerService.getLedger(contactId, { reportType: 'detailed', dateType: 'all' }),
                    fetchCustomerTerms(contactId),
                    fetchSalesAgents()
                ]);
                if (detail) {
                    setContact((previous) => {
                        const merged = { ...(previous || {}), ...detail } as Contact;
                        // List marks Daily Call recovery buyers Inactive. Detail can
                        // briefly return raw Active if classification is unavailable;
                        // never flash Active over a list Inactive standing.
                        if (
                            previous?.status === CustomerStatus.INACTIVE
                            && merged.status === CustomerStatus.ACTIVE
                        ) {
                            merged.status = CustomerStatus.INACTIVE;
                        }
                        return merged;
                    });
                    setSelectedSalesAgent(detail.assignedAgentId || '');
                    // Don't call onUpdate here - only update parent when user makes explicit changes
                    // This prevents status flickering due to API data inconsistencies
                }
                const ledgerTransactions = ledgerRowsToContactTransactions(ledger.rows);
                setTransactions(ledgerTransactions);
                setLedgerSalesRows(ledger.rows);
                setMetrics({
                    ...ledger.metrics,
                    total_purchases: ledger.metrics.dealership_sales,
                    average_order_value: ledgerTransactions.length > 0
                        ? ledgerTransactions.reduce((sum, transaction) => sum + transaction.amount, 0) / ledgerTransactions.length
                        : 0,
                    last_purchase_date: ledgerTransactions[0]?.date || null,
                });
                setTerms(customerTerms);
                setSalesAgents(agents);
            } catch (err) {
                setLedgerError(err instanceof Error ? err.message : 'Unable to load customer ledger sales.');
                console.error("Failed to load customer details", err);
            } finally {
                setLoading(false);
            }
        };

        loadData();
    }, [contactId, revision]);

    // Handler for saving sales agent assignment
    const handleSaveSalesAgent = async () => {
        if (!contact || !contactId) return;
        if (!isMasterUserAccount(currentUser)) {
            toast.error('Only the Master User can assign a sales agent.');
            setIsEditingSalesAgent(false);
            return;
        }

        setIsSaving(true);
        try {
            const selectedAgentName = salesAgents.find((agent) => agent.id === selectedSalesAgent)?.full_name || '';
            await updateContact(contactId, {
                assignedAgentId: selectedSalesAgent,
                salesman: selectedAgentName,
            });
            const updatedContact = {
                ...contact,
                assignedAgentId: selectedSalesAgent,
                assignedAgent: selectedAgentName,
                salesman: selectedAgentName,
            };
            setContact(updatedContact);
            onUpdate(updatedContact);
            setIsEditingSalesAgent(false);
            toast.success('Sales agent updated successfully');
        } catch (err) {
            console.error('Failed to update sales agent:', err);
            toast.error('Failed to update sales agent');
        } finally {
            setIsSaving(false);
        }
    };

    const handleCancelEditSalesAgent = () => {
        setSelectedSalesAgent(contact?.assignedAgentId || '');
        setIsEditingSalesAgent(false);
    };

    const handleToggleStar = async () => {
        if (!contact || !isMasterUserAccount(currentUser) || isSavingStar) return;
        const nextIsStarred = !contact.isStarred;
        setIsSavingStar(true);
        try {
            await setCustomerStarred(contact.id, nextIsStarred);
            const updatedContact = { ...contact, isStarred: nextIsStarred };
            setContact(updatedContact);
            onUpdate(updatedContact);
            toast.success(nextIsStarred ? 'Customer starred' : 'Customer star removed');
        } catch (error) {
            console.error('Failed to update customer star:', error);
            toast.error('Failed to update customer star');
        } finally {
            setIsSavingStar(false);
        }
    };

    if (!contact) return <div className="p-8 text-center text-slate-400">Select a customer</div>;

    // Header Calculations
    const Initials = contact.company
        ? contact.company.substring(0, 2).toUpperCase()
        : contact.name ? contact.name.substring(0, 2).toUpperCase() : '??';
    const normalizedPriceGroup = contact.priceGroup ? normalizePriceGroup(contact.priceGroup) : '';
    const primaryContactSummary = getPrimaryContactSummary(contact);

    return (
        <div className="min-h-full flex flex-col bg-slate-50 dark:bg-slate-950 overflow-visible animate-fadeIn">

            {/* 1. Ultra Headers (Glass / Premium feel) */}
                <div className="z-10 border-b border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
                    <div className="relative h-[172px] bg-gradient-to-r from-slate-700 via-brand-blue to-blue-500 sm:h-[230px]">
                        {contact.recordImage && !recordImageFailed ? (
                            <button type="button" className="h-full w-full cursor-zoom-in" aria-label="View full customer image" onClick={() => setShowFullRecordImage(true)}>
                                <img src={contact.recordImage} alt={`${contact.company || contact.name || 'Customer'} cover photo`} className="h-full w-full object-cover" style={{ objectPosition: contact.recordImagePosition?.replace(',', '% ') }} onError={() => setRecordImageFailed(true)} />
                            </button>
                        ) : (
                            <div className="flex h-full items-center justify-center text-6xl font-bold tracking-widest text-white/80" aria-hidden="true">{Initials}</div>
                        )}
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/45 to-transparent" aria-hidden="true" />
                    </div>
                    <div className="flex flex-wrap items-start justify-between gap-4 p-4 sm:p-5">
                    <div className="min-w-0">
                            <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
                                <CompanyName name={contact.company} pastName={contact.pastName} entity={contact} showStar={false} />
                                {isMasterUserAccount(currentUser) ? (
                                    <button type="button" onClick={handleToggleStar} disabled={isSavingStar} aria-label={contact.isStarred ? 'Remove customer star' : 'Star customer'} title={contact.isStarred ? 'Remove customer star' : 'Star customer'} className="rounded p-1 text-amber-500 hover:bg-amber-50 disabled:opacity-50 dark:hover:bg-amber-500/10">
                                        <Star className="h-4 w-4" fill={contact.isStarred ? 'currentColor' : 'none'} />
                                    </button>
                                ) : contact.isStarred ? (
                                    <Star aria-label="Starred customer" title="Starred customer" className="h-4 w-4 shrink-0 text-amber-500" fill="currentColor" />
                                ) : null}
                            </h1>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                <span className="flex items-center gap-1.5">
                                    <User className="w-3.5 h-3.5" />
                                    {primaryContactSummary.name}
                                    {primaryContactSummary.number && <span className="font-normal">@{primaryContactSummary.number}</span>}
                                </span>
                                <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                <span className="flex items-center gap-1.5">
                                    <MapPin className="w-3.5 h-3.5" />
                                    {contact.city || contact.area || 'Unknown Location'}
                                </span>
                                {contact.salesman && (
                                    <>
                                        <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                        <span className="flex items-center gap-1.5">
                                            <UserCog className="w-3.5 h-3.5" />
                                            {contact.salesman}
                                        </span>
                                    </>
                                )}
                            </div>
                        </div>

                    <div className="shrink-0 text-right">
                        <div className="mb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Outstanding Balance</div>
                        <div className={`text-xl font-mono font-bold ${(contact.balance || 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                            }`}>
                            ₱{(contact.balance || 0).toLocaleString()}
                        </div>
                        <div className="mt-1 flex justify-end gap-2">
                            <span className={`px-2 py-0.5 rounded textxs font-bold uppercase border ${contact.status === CustomerStatus.ACTIVE ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 'bg-slate-100 text-slate-500 border-slate-200'
                                }`}>
                                {contact.status}
                            </span>
                            <span className="px-2 py-0.5 rounded text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                {normalizedPriceGroup || 'No Group'}
                            </span>
                        </div>
                        <div className="mt-2 flex flex-wrap justify-end gap-2">
                            <CallCustomerButton
                                phoneNumber={contact.phone || contact.mobile}
                                customerId={contact.id}
                            />
                            {onEditContact && (
                                <button
                                    onClick={() => onEditContact(contact)}
                                    className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-brand-blue hover:text-blue-700 border border-blue-100 hover:border-blue-200 rounded-lg bg-blue-50/60 dark:bg-blue-900/20 dark:border-blue-900/40 transition-colors"
                                >
                                    <Pencil className="w-3.5 h-3.5" />
                                    Edit Details
                                </button>
                            )}
                            {onDeleteCustomer && (
                                <button
                                    type="button"
                                    onClick={onDeleteCustomer}
                                    className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-1.5 text-xs font-bold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-100 dark:border-rose-900/40 dark:bg-rose-900/20 dark:text-rose-400"
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Delete Customer
                                </button>
                            )}
                        </div>
                    </div>
                    </div>
                </div>

                {/* Navigation Tabs */}
                <div className="mt-4 flex min-w-0 items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200/80 bg-slate-50/80 p-1 pb-1 custom-scrollbar dark:border-slate-800 dark:bg-slate-950/60">
                    {[
                        { id: 'overview', label: 'Overview', icon: Activity },
                        { id: 'history', label: 'Sales History', icon: ShoppingBag },
                        { id: 'calls', label: 'Calls', icon: Phone },
                        { id: 'sales-report', label: 'Call Report', icon: MessageSquare },
                        { id: 'inquiries', label: 'Inquiries', icon: MessageSquare },
                        { id: 'incidents', label: 'Incidents', icon: AlertCircle },
                        { id: 'returns', label: 'Returns', icon: RotateCcw },
                        { id: 'financials', label: 'Financials', icon: DollarSign },
                        { id: 'profile', label: 'Profile', icon: User },
                    ].map(tab => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id as any)}
                            className={`
                 relative flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition-all duration-200
                 ${activeTab === tab.id
                                    ? 'bg-white text-brand-blue shadow-sm ring-1 ring-slate-200/70 dark:bg-slate-800 dark:ring-slate-700'
                                    : 'text-slate-500 hover:bg-white/70 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
                                }
               `}
                        >
                            <tab.icon className="w-4 h-4" />
                            {tab.label}
                            {activeTab === tab.id && (
                                <span className="absolute bottom-0 left-1/2 h-0.5 w-5 -translate-x-1/2 rounded-full bg-brand-blue" />
                            )}
                        </button>
                    ))}
                </div>
            </div>
            <RecordImageLightbox src={contact.recordImage || ''} alt={`${contact.company || contact.name || 'Customer'} full image`} isOpen={showFullRecordImage} onClose={() => setShowFullRecordImage(false)} />

            {/* 2. Content Area */}
            <div className="flex-none p-4">

                {loading && (
                    <div className="flex justify-center py-12">
                        <div className="animate-pulse flex flex-col items-center gap-4">
                            <div className="w-12 h-12 bg-slate-200 dark:bg-slate-800 rounded-full"></div>
                            <div className="h-4 w-32 bg-slate-200 dark:bg-slate-800 rounded"></div>
                        </div>
                    </div>
                )}

                {!loading && activeTab === 'overview' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {/* Key Metrics Card */}
                        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm col-span-1 shadow-sm">
                            <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-4 flex items-center gap-2">
                                <TrendingUp className="w-4 h-4 text-brand-blue" /> Performance
                            </h3>
                            <div className="space-y-4">
                                <div className="flex justify-between items-center py-2 border-b border-slate-100 dark:border-slate-800">
                                    <span className="text-sm text-slate-500">Total Sales (Lifetime)</span>
                                    <span className="font-mono font-bold">₱{(metrics?.total_purchases || contact.totalSales || 0).toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between items-center py-2 border-b border-slate-100 dark:border-slate-800">
                                    <span className="text-sm text-slate-500">Average Order</span>
                                    <span className="font-mono font-bold">₱{(metrics?.average_order_value || 0).toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between items-center py-2 border-b border-slate-100 dark:border-slate-800">
                                    <span className="text-sm text-slate-500">Last Purchase</span>
                                    <span className="font-medium text-sm">
                                        {formatLastPurchaseForDisplay(metrics?.last_purchase_date)}
                                    </span>
                                </div>
                                <div className="flex justify-between items-center py-2">
                                    <span className="text-sm text-slate-500">Credit utilization</span>
                                    <div className="text-right">
                                        <div className="text-xs font-bold mb-1">
                                            {Math.round(((contact.balance || 0) / (contact.creditLimit || 1)) * 100)}%
                                        </div>
                                        <div className="w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-brand-blue rounded-full"
                                                style={{ width: `${Math.min(((contact.balance || 0) / (contact.creditLimit || 1)) * 100, 100)}%` }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <CustomerYearlySales rows={ledgerSalesRows} error={ledgerError} />

                        {/* Recent Activity Stream */}
                        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm col-span-1 md:col-span-2">
                            <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-4 flex items-center gap-2">
                                <Clock className="w-4 h-4 text-purple-500" /> Recent Activity
                            </h3>
                            <div className="space-y-0">
                                {transactions.slice(0, 5).map((tx, i) => (
                                    <div key={tx.id || i} className="flex items-center gap-4 py-3 border-b border-slate-100 dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-800/50 -mx-5 px-5 transition-colors cursor-pointer">
                                        <div className="w-8 h-8 rounded-full bg-slate-50 dark:bg-slate-800 flex items-center justify-center shrink-0">
                                            {getTransactionIcon(tx.type)}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex justify-between">
                                                <span className="font-medium text-sm text-slate-800 dark:text-slate-200">{tx.label}</span>
                                                <span className="text-xs text-slate-400">{formatSystemDate(new Date(tx.date))}</span>
                                            </div>
                                            <div className="flex justify-between mt-1">
                                                <div className="text-xs text-slate-500 capitalize">{tx.type.replace('_', ' ')} • <span className={
                                                    tx.status === 'paid' ? 'text-emerald-600 font-bold' :
                                                        tx.status === 'pending' ? 'text-amber-600 font-bold' : 'text-slate-500'
                                                }>{tx.status}</span></div>
                                                <div className={`font-bold font-mono text-sm ${tx.type === 'sales_return' ? 'text-rose-500' : 'text-slate-700 dark:text-slate-300'
                                                    }`}>
                                                    {tx.type === 'sales_return' ? '-' : ''}{formatCurrency(tx.amount || 0, true)}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                                {transactions.length === 0 && (
                                    <div className="text-center py-8 text-slate-400 italic">No recent transactions found.</div>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {!loading && activeTab === 'history' && (
                    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                        <table className="w-full text-left border-collapse">
                            <thead className="bg-slate-50 dark:bg-slate-800 text-xs uppercase font-bold text-slate-500">
                                <tr>
                                    <th className="p-4">Date</th>
                                    <th className="p-4">Transaction</th>
                                    <th className="p-4">Reference</th>
                                    <th className="p-4">Status</th>
                                    <th className="p-4 text-right">Amount</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {transactions.filter(t => ['invoice', 'order_slip', 'sales_order'].includes(t.type)).map((tx) => (
                                    <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                                        <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{formatSystemDate(new Date(tx.date))}</td>
                                        <td className="p-4">
                                            <div className="flex items-center gap-2">
                                                {getTransactionIcon(tx.type)}
                                                <span className="text-sm font-medium capitalize">{tx.type.replace('_', ' ')}</span>
                                            </div>
                                        </td>
                                        <td className="p-4 text-sm font-mono text-slate-600 dark:text-slate-400">{tx.number || '-'}</td>
                                        <td className="p-4">
                                            <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold border ${tx.status === 'paid' || tx.status === 'finalized' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' :
                                                    tx.status === 'overdue' ? 'bg-rose-50 text-rose-600 border-rose-100' :
                                                        'bg-amber-50 text-amber-600 border-amber-100'
                                                }`}>
                                                {tx.status || 'Unknown'}
                                            </span>
                                        </td>
                                        <td className="p-4 text-right font-mono font-bold text-slate-700 dark:text-slate-300">
                                            {formatCurrency(tx.amount || 0, true)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {!loading && activeTab === 'calls' && (
                    <CustomerCallHistoryCard customerId={contact.id} />
                )}

                {!loading && activeTab === 'sales-report' && (
                    <CustomerSalesReportChat
                        contactId={contact.id}
                        currentUser={currentUser || null}
                        viewOnly={!currentUser}
                        className="min-h-[24rem]"
                        initialActivityRef={initialActivityRef}
                    />
                )}

                {/* Placeholder for other tabs (Inquiries, Financials, etc.) reuse same table style or specialized components */}
                {!loading && activeTab === 'inquiries' && <CustomerHistoryTab contactId={contactId} kind="inquiries" />}

                {!loading && activeTab === 'incidents' && (
                    <IncidentReportTab
                        contactId={contactId}
                        currentUser={getLocalAuthSession()?.userProfile || null}
                        customerName={contact?.company || ''}
                    />
                )}

                {!loading && activeTab === 'profile' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                        <div className="md:col-span-2"><CustomerRequestsTab contactId={contactId} contact={contact} currentUser={getLocalAuthSession()?.userProfile || null} /></div>
                        <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
                            <h3 className="font-bold text-slate-800 dark:text-white mb-6 border-b pb-2">Contact Information</h3>
                            <div className="space-y-4">
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Primary Contact</label>
                                    <div className="flex items-center gap-2 mt-1">
                                        <User className="w-4 h-4 text-slate-400" />
                                        <span className="font-medium">{contact.name}</span>
                                    </div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Email</label>
                                    <div className="flex items-center gap-2 mt-1">
                                        <Mail className="w-4 h-4 text-slate-400" />
                                        <span className="font-medium">{contact.email || '-'}</span>
                                    </div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Phone</label>
                                    <div className="flex items-center gap-2 mt-1">
                                        <Phone className="w-4 h-4 text-slate-400" />
                                        <span className="font-medium">{contact.phone || contact.mobile || '-'}</span>
                                    </div>
                                </div>
                                <CustomerFacebookProfiles customerId={contact.id} />
                            </div>
                        </div>

                        <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
                            <h3 className="font-bold text-slate-800 dark:text-white mb-6 border-b pb-2">Address &amp; Location</h3>
                            <div className="space-y-4">
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Address</label>
                                    <div className="mt-1">{contact.address || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Delivery Addresses</label>
                                    <div className="mt-1 space-y-1">{(() => {
                                        const addresses = (contact.deliveryAddresses?.length ? contact.deliveryAddresses : [contact.deliveryAddress]).filter(Boolean);
                                        return addresses.length ? addresses.map((address) => <div key={address}>{address}</div>) : '-';
                                    })()}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Area</label>
                                    <div className="mt-1">{contact.area || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">City</label>
                                    <div className="mt-1">{contact.city || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Province</label>
                                    <div className="mt-1">{contact.province || '-'}</div>
                                </div>
                            </div>
                        </div>

                        <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
                            <h3 className="font-bold text-slate-800 dark:text-white mb-6 border-b pb-2">Business Details</h3>
                            <div className="space-y-4">
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">TIN</label>
                                    <div className="font-mono mt-1">{contact.tin || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Business Line</label>
                                    <div className="mt-1">{contact.businessLine || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Transaction Type</label>
                                    <div className="mt-1">{contact.transactionType || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">VAT Type</label>
                                    <div className="mt-1">{isVatApplicableToTransactionType(contact.transactionType) ? (contact.vatType || '-') : VAT_NOT_APPLICABLE_LABEL}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Terms</label>
                                    <div className="mt-1">{contact.terms || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Debt Type</label>
                                    <div className="mt-1">{contact.debtType || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Price Group</label>
                                    <div className="mt-1">{normalizedPriceGroup || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Preferred Brand</label>
                                    <div className="mt-1">{formatPreferredBrand(contact.preferredBrand)}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Customer Since</label>
                                    <div className="mt-1">{formatCustomerSince(contact.customerSince) || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Refer By</label>
                                    <div className="mt-1">{contact.referBy || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Notes / Comment</label>
                                    <div className="mt-1 whitespace-pre-wrap">{contact.comment || '-'}</div>
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-400 uppercase">Credit Limit</label>
                                    <div className="font-mono font-bold text-brand-blue mt-1">₱{(contact.creditLimit || 0).toLocaleString()}</div>
                                </div>
                            </div>
                        </div>

                        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden md:col-span-2">
                            <div className="p-6 border-b border-slate-200 dark:border-slate-800">
                                <h3 className="font-bold text-slate-800 dark:text-white">Contact Persons</h3>
                            </div>
                            {contact.contactPersons?.length ? (
                                <table className="w-full text-left border-collapse">
                                    <thead className="bg-slate-50 dark:bg-slate-800 text-xs uppercase font-bold text-slate-500">
                                        <tr>
                                            <th className="p-4">Name</th>
                                            <th className="p-4">Mobile</th>
                                            <th className="p-4">Phone</th>
                                            <th className="p-4">Email</th>
                                            <th className="p-4">Position</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {contact.contactPersons.map((cp) => (
                                            <tr key={cp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                                                <td className="p-4 text-sm font-medium text-slate-800 dark:text-slate-200">{cp.name || '-'}</td>
                                                <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{cp.mobile || '-'}</td>
                                                <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{cp.telephone || '-'}</td>
                                                <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{cp.email || '-'}</td>
                                                <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{cp.position || '-'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            ) : (
                                <div className="p-6 text-sm italic text-slate-400">No contact persons available.</div>
                            )}
                        </div>

                        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden md:col-span-2">
                            <div className="p-6 border-b border-slate-200 dark:border-slate-800">
                                <h3 className="font-bold text-slate-800 dark:text-white">Terms Log</h3>
                            </div>
                            {terms.length ? (
                                <table className="w-full text-left border-collapse">
                                    <thead className="bg-slate-50 dark:bg-slate-800 text-xs uppercase font-bold text-slate-500">
                                        <tr>
                                            <th className="p-4">#</th>
                                            <th className="p-4">Since</th>
                                            <th className="p-4">Class Code</th>
                                            <th className="p-4">Quota</th>
                                            <th className="p-4">Terms</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {terms.map((term, index) => (
                                            <tr key={term.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                                                <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{index + 1}</td>
                                                <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{term.since || '-'}</td>
                                                <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{term.classCode || '-'}</td>
                                                <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{term.quota ? `₱${term.quota.toLocaleString()}` : '-'}</td>
                                                <td className="p-4 text-sm text-slate-600 dark:text-slate-400">{term.terms || '-'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            ) : (
                                <div className="p-6 text-sm italic text-slate-400">No terms history available.</div>
                            )}
                        </div>

                        {/* Sales Agent Assignment Card */}
                        <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm md:col-span-2">
                            <div className="flex items-center justify-between mb-6 border-b pb-2">
                                <h3 className="font-bold text-slate-800 dark:text-white flex items-center gap-2">
                                    <UserCog className="w-4 h-4 text-brand-blue" />
                                    Sales Agent Assignment
                                </h3>
                                {!isEditingSalesAgent && isMasterUserAccount(currentUser) && (
                                    <button
                                        onClick={() => setIsEditingSalesAgent(true)}
                                        className="text-xs font-bold text-brand-blue hover:text-blue-700 transition-colors px-3 py-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20"
                                    >
                                        Change Agent
                                    </button>
                                )}
                            </div>

                            {!isEditingSalesAgent ? (
                                <div className="space-y-4">
                                    <div>
                                        <label className="text-xs font-bold text-slate-400 uppercase">Assigned Sales Agent</label>
                                        <div className="flex items-center gap-3 mt-2 p-3 bg-slate-50 dark:bg-slate-800 rounded-lg">
                                            <UserCog className="w-5 h-5 text-brand-blue" />
                                            <span className="font-medium text-slate-800 dark:text-slate-200">
                                                {contact.salesman || 'No agent assigned'}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <div>
                                        <label className="text-xs font-bold text-slate-400 uppercase mb-2 block">Select Sales Agent</label>
                                        <select
                                            value={selectedSalesAgent}
                                            onChange={(e) => setSelectedSalesAgent(e.target.value)}
                                            className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-brand-blue focus:border-transparent transition-all"
                                            disabled={isSaving}
                                        >
                                            <option value="">-- No Agent --</option>
                                            {salesAgents.map((agent) => (
                                                <option key={agent.id} value={agent.id}>
                                                    {agent.full_name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="flex gap-3">
                                        <button
                                            onClick={handleSaveSalesAgent}
                                            disabled={isSaving}
                                            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-brand-blue text-white rounded-lg hover:bg-blue-700 transition-colors font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <Save className="w-4 h-4" />
                                            {isSaving ? 'Saving...' : 'Save'}
                                        </button>
                                        <button
                                            onClick={handleCancelEditSalesAgent}
                                            disabled={isSaving}
                                            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <XIcon className="w-4 h-4" />
                                            Cancel
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {!loading && activeTab === 'returns' && <CustomerHistoryTab contactId={contactId} kind="returns" />}

                {!loading && activeTab === 'financials' && (
                    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-6">
                        <h3 className="font-bold text-lg mb-4">Financial Overview</h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                            <div className="p-4 bg-slate-50 rounded-lg">
                                <div className="text-xs text-slate-500 uppercase font-bold">Credit Limit</div>
                                <div className="text-xl font-mono font-bold text-slate-800">₱{(contact.creditLimit || 0).toLocaleString()}</div>
                            </div>
                            <div className="p-4 bg-slate-50 rounded-lg">
                                <div className="text-xs text-slate-500 uppercase font-bold">Total Debt</div>
                                <div className="text-xl font-mono font-bold text-rose-600">₱{(contact.balance || 0).toLocaleString()}</div>
                            </div>
                            <div className="p-4 bg-slate-50 rounded-lg">
                                <div className="text-xs text-slate-500 uppercase font-bold">Available Credit</div>
                                <div className="text-xl font-mono font-bold text-emerald-600">
                                    ₱{Math.max(0, (contact.creditLimit || 0) - (contact.balance || 0)).toLocaleString()}
                                </div>
                            </div>
                        </div>

                        <h4 className="font-bold text-sm text-slate-600 mb-2 uppercase">Unpaid Invoices</h4>
                        <div className="space-y-2">
                            {transactions.filter(t => t.type === 'invoice' && (t.status === 'unpaid' || t.status === 'overdue' || (t.balance && t.balance > 0))).map(tx => (
                                <div key={tx.id} className="flex justify-between items-center p-3 border border-slate-200 rounded-lg bg-white">
                                    <div className="flex items-center gap-3">
                                        <AlertCircle className="w-4 h-4 text-rose-500" />
                                        <div>
                                            <div className="font-bold text-sm">{tx.label}</div>
                                            <div className="text-xs text-slate-400">Due: {formatSystemDate(new Date(tx.date))}</div>
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        <div className="font-bold text-rose-600">₱{(tx.balance || tx.amount).toLocaleString()}</div>
                                        <div className="text-xs text-slate-400">Original: ₱{tx.amount.toLocaleString()}</div>
                                    </div>
                                </div>
                            ))}
                            {transactions.filter(t => t.type === 'invoice' && ((t.balance && t.balance > 0) || t.status === 'overdue')).length === 0 && (
                                <div className="text-sm text-slate-500 italic">No unpaid invoices. Good standing.</div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default CustomerDetailPanel;
