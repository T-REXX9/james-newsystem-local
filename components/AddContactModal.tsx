import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { CustomerStatus, DealStage, Contact, ContactPerson, type CustomerVatType, type UserProfile } from '../types';
import ValidationSummary from './ValidationSummary';
import FieldHelp from './FieldHelp';
import {
  DEFAULT_CUSTOMER_VAT_TYPE,
  DEFAULT_INVOICE_VAT_PERCENTAGE,
  DEFAULT_INVOICE_VAT_TYPE,
  INVOICE_VAT_TYPES,
  isVatApplicableToTransactionType,
  resolveInvoiceVatType,
  VAT_NOT_APPLICABLE_LABEL,
} from '../constants/customerVat';
import { CUSTOMER_PREFERRED_BRANDS, type CustomerPreferredBrand } from '../constants/customerPreferredBrand';
import { WRITABLE_PRICING_GROUP_OPTIONS, normalizeToWritablePriceCode } from '../constants/pricingGroups';
import { validateMaxLength, validateOptionalEmail, validateOptionalPhone, validateRequired } from '../utils/formValidation';
import { parseSupabaseError } from '../utils/errorHandler';
import { formatCustomerSince } from '../utils/formatUtils';
import { useToast } from './ToastProvider';
import { fetchContactById, fetchSalesAgents, fetchSimilarCustomerNames, type SimilarCustomerNameMatch } from '../services/customerDatabaseLocalApiService';
import RecordImagePicker from './RecordImagePicker';
import { getLocalAuthSession } from '../services/localAuthService';
import { isMasterUserAccount } from '../constants';
import DuplicateApprovalModal from './DuplicateApprovalModal';
import { fetchProspectTeamOptions, type ProspectTeamOption } from '../services/teamLocalApiService';
import { fetchPaymentTerms } from '../services/paymentTermLocalApiService';
import SearchableSelect from './SearchableSelect';

const TRANSACTION_TYPE_OPTIONS = ['Order Slip', 'Invoice'] as const;

const conflictComparisonFields: Array<[string, (contact: Partial<Contact>) => unknown]> = [
  ['Company name', contact => contact.company], ['Previous company name', contact => contact.pastName],
  ['Customer since', contact => contact.customerSince], ['Team', contact => contact.team],
  ['Sales agent', contact => contact.salesman || contact.assignedAgent], ['Referred by', contact => contact.referBy],
  ['Contact persons', contact => contact.contactPersons?.map(person => [person.name, person.position, person.telephone, person.mobile, person.email].filter(Boolean).join(' · ')).join('\n')],
  ['Email', contact => contact.email], ['Phone', contact => [contact.phone, contact.mobile].filter(Boolean).join(' · ')],
  ['Address', contact => [contact.address, contact.city, contact.province, contact.area].filter(Boolean).join(', ')],
  ['Delivery addresses', contact => [contact.deliveryAddress, ...(contact.deliveryAddresses || [])].filter(Boolean).join('\n')],
  ['TIN', contact => contact.tin], ['Business line', contact => contact.businessLine],
  ['Payment terms', contact => contact.terms], ['Transaction type', contact => contact.transactionType],
  ['VAT type', contact => contact.vatType], ['VAT percentage', contact => contact.vatPercentage],
  ['Price group', contact => contact.priceGroup], ['Price code', contact => contact.priceCode],
  ['Discount code', contact => contact.discountCode], ['Credit limit', contact => contact.creditLimit],
  ['Dealership terms', contact => contact.dealershipTerms], ['Dealership since', contact => contact.dealershipSince],
  ['Dealership quota', contact => contact.dealershipQuota], ['Preferred brand', contact => contact.preferredBrand],
  ['Customer code', contact => contact.codeText], ['Status', contact => contact.status],
  ['Verification', contact => contact.verification],
  ['Hidden from lists', contact => contact.isHidden === undefined ? '' : contact.isHidden ? 'Yes' : 'No'],
  ['Debt type', contact => contact.debtType], ['Customer note', contact => contact.comment],
  ['Last contact date', contact => contact.lastContactDate], ['Deal value', contact => contact.dealValue],
  ['Lead stage', contact => contact.stage],
  ['Interactions', contact => contact.interactions?.map(item => [item.date, item.type, item.notes, item.sentiment].filter(Boolean).join(' · ')).join('\n')],
  ['Sales history', contact => contact.salesHistory?.map(item => [item.date, item.product, item.amount, item.status].filter(Boolean).join(' · ')).join('\n')],
  ['Top products', contact => contact.topProducts?.join('\n')],
  ['AI score', contact => contact.aiScore], ['AI reasoning', contact => contact.aiReasoning],
  ['Win probability', contact => contact.winProbability], ['Next best action', contact => contact.nextBestAction],
  ['Recorded comments', contact => contact.comments?.map(comment => comment.text).join('\n')],
  ['Duplicate override reason', contact => contact.duplicateOverrideReason],
];

const comparisonText = (value: unknown): string => value === null || value === undefined || String(value).trim() === '' ? '—' : String(value);

interface ToastOverride {
  title?: string;
  description?: string;
  durationMs?: number;
}

interface ToastOverrides {
  success?: ToastOverride;
  error?: ToastOverride;
}

interface AddContactModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: Omit<Contact, 'id'>) => Promise<Contact | { pendingApproval: true } | void>;
  mode?: 'create' | 'edit';
  initialData?: Contact;
  defaultVerification?: string;
  title?: string;
  submitLabel?: string;
  enableToasts?: boolean;
  toastOverrides?: ToastOverrides;
  preventContactPersonRemoval?: boolean;
  restrictProspectStatus?: boolean;
}

const AddContactModal: React.FC<AddContactModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  mode = 'create',
  initialData,
  defaultVerification = '',
  title,
  submitLabel,
  enableToasts = false,
  toastOverrides,
  preventContactPersonRemoval = false,
  restrictProspectStatus = false,
}) => {
  const [loading, setLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [submitCount, setSubmitCount] = useState(0);
  const [similarNameMatches, setSimilarNameMatches] = useState<SimilarCustomerNameMatch[]>([]);
  const [checkingCompanyName, setCheckingCompanyName] = useState(false);
  const [showConflictComparison, setShowConflictComparison] = useState(false);
  const [conflictCustomers, setConflictCustomers] = useState<Array<Contact | null>>([]);
  const [loadingConflictCustomers, setLoadingConflictCustomers] = useState(false);
  const [conflictLoadError, setConflictLoadError] = useState('');
  const conflictRequestRef = useRef(0);
  const [duplicateOverrideReason, setDuplicateOverrideReason] = useState('');
  const [salesAgents, setSalesAgents] = useState<UserProfile[]>([]);
  const [teams, setTeams] = useState<ProspectTeamOption[]>([]);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [teamLoadError, setTeamLoadError] = useState('');
  const [showDuplicateApprovalModal, setShowDuplicateApprovalModal] = useState(false);
  const [pendingDuplicates, setPendingDuplicates] = useState<any[]>([]);
  const checkCompanyNameTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  const { addToast } = useToast();
  
  type ContactPersonDraft = Omit<ContactPerson, 'id'> & { id?: string };

  const today = new Date().toISOString().split('T')[0];
  const isEditMode = mode === 'edit';
  const canAssignSalesAgent = isMasterUserAccount(getLocalAuthSession()?.userProfile);

  const createEmptyContactPerson = (): ContactPersonDraft => ({
    id: undefined,
    enabled: true,
    name: '',
    position: '',
    birthday: '',
    telephone: '',
    mobile: '',
    email: '',
  });

  const phoneValueUnchanged = (current: string, original: string | undefined): boolean =>
    String(current || '').trim() === String(original || '').trim();

  const buildInitialFormData = (): Partial<Contact> => ({
    company: '',
    customerSince: today,
    lastContactDate: today,
    team: '',
    salesman: '',
    assignedAgentId: '',
    referBy: '',
    address: '',
    province: '',
    city: '',
    deliveryAddress: '',
    area: '',
    tin: '',
    priceGroup: 'vip 3',
    businessLine: '',
    terms: '',
    transactionType: '',
    vatType: DEFAULT_CUSTOMER_VAT_TYPE,
    vatPercentage: '12',
    dealershipTerms: '',
    dealershipSince: '',
    dealershipQuota: 0,
    creditLimit: 0,
    preferredBrand: '',
    status: ((CustomerStatus && CustomerStatus.PROSPECTIVE) || 'Prospective') as CustomerStatus,
    verification: defaultVerification,
    isHidden: false,
    debtType: 'Good',
    comment: '',
    // Legacy fields initialization
    dealValue: 0,
    stage: DealStage.NEW,
    interactions: [],
    comments: [],
    salesHistory: [],
    topProducts: [],
    avatar: `https://i.pravatar.cc/150?u=${Date.now()}`,
    recordImage: '',
    recordImagePosition: '50,50',
  });

  const buildFormDataFromContact = (contact?: Contact): Partial<Contact> => ({
    ...buildInitialFormData(),
    company: contact?.company || '',
    customerSince: contact?.customerSince || '',
    lastContactDate: contact?.lastContactDate || today,
    team: contact?.team || '',
    salesman: contact?.salesman || '',
    assignedAgentId: contact?.assignedAgentId || '',
    referBy: contact?.referBy || '',
    address: contact?.address || '',
    province: contact?.province || '',
    city: contact?.city || '',
    deliveryAddress: contact?.deliveryAddress || '',
    deliveryAddresses: contact?.deliveryAddresses?.length
      ? contact.deliveryAddresses
      : (contact?.deliveryAddress ? [contact.deliveryAddress] : ['']),
    area: contact?.area || '',
    tin: contact?.tin || '',
    priceGroup: normalizeToWritablePriceCode(contact?.priceGroup || contact?.priceCode),
    businessLine: contact?.businessLine || '',
    terms: contact?.terms || '',
    transactionType: contact?.transactionType || '',
    vatType: contact?.vatType || DEFAULT_CUSTOMER_VAT_TYPE,
    vatPercentage: contact?.vatPercentage || '12',
    dealershipTerms: contact?.dealershipTerms || '',
    dealershipSince: contact?.dealershipSince || '',
    dealershipQuota: contact?.dealershipQuota ?? 0,
    creditLimit: contact?.creditLimit ?? 0,
    preferredBrand: contact?.preferredBrand || '',
    status: (contact?.status as CustomerStatus) || (((CustomerStatus && CustomerStatus.PROSPECTIVE) || 'Prospective') as CustomerStatus),
    verification: contact?.verification || defaultVerification,
    isHidden: !!contact?.isHidden,
    debtType: contact?.debtType || 'Good',
    comment: contact?.comment || '',
    dealValue: contact?.dealValue ?? 0,
    stage: (contact?.stage as DealStage) || DealStage.NEW,
    interactions: contact?.interactions || [],
    comments: contact?.comments || [],
    salesHistory: contact?.salesHistory || [],
    topProducts: contact?.topProducts || [],
    avatar: contact?.avatar || `https://i.pravatar.cc/150?u=${Date.now()}`,
    recordImage: contact?.recordImage || '',
    recordImagePosition: contact?.recordImagePosition || '50,50',
  });

  const buildContactPersonsFromContact = (contact?: Contact): ContactPersonDraft[] => {
    const persons = contact?.contactPersons || [];
    if (persons.length === 0) {
      const fallbackPerson = createEmptyContactPerson();
      return [{
        ...fallbackPerson,
        name: contact?.name && contact.name !== contact.company ? contact.name : '',
        telephone: contact?.phone || '',
        mobile: contact?.mobile || '',
        email: contact?.email || '',
      }];
    }
    return persons.map(person => ({
      id: person.id,
      enabled: person.enabled ?? true,
      name: person.name || '',
      position: person.position || '',
      birthday: person.birthday || '',
      telephone: person.telephone || '',
      mobile: person.mobile || '',
      email: person.email || '',
    }));
  };

  const [contactPersons, setContactPersons] = useState<ContactPersonDraft[]>([createEmptyContactPerson()]);
  const [formData, setFormData] = useState<Partial<Contact>>(
    isEditMode ? buildFormDataFromContact(initialData) : buildInitialFormData()
  );
  const isCreatingProspect = !isEditMode
    && String(formData.status || '').toLowerCase() === String(CustomerStatus.PROSPECTIVE).toLowerCase();
  const isVatApplicable = isVatApplicableToTransactionType(formData.transactionType);
  const [paymentTermNames, setPaymentTermNames] = useState<string[]>([]);
  const [loadingPaymentTerms, setLoadingPaymentTerms] = useState(false);
  const paymentTermOptions = useMemo(() => {
    // Keep a customer's existing free-text term selectable even when it is
    // not (or no longer) in the Payment Terms maintenance list.
    const currentTerm = String(formData.terms || '').trim();
    const names = currentTerm && !paymentTermNames.some((name) => name === currentTerm)
      ? [currentTerm, ...paymentTermNames]
      : paymentTermNames;
    return [{ value: '', label: 'No terms' }, ...names.map((name) => ({ value: name, label: name }))];
  }, [formData.terms, paymentTermNames]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoadingPaymentTerms(true);
    fetchPaymentTerms()
      .then((terms) => {
        if (active) setPaymentTermNames(terms.map((term) => term.name).filter(Boolean));
      })
      .catch((error) => console.error('Failed to load payment terms:', error))
      .finally(() => {
        if (active) setLoadingPaymentTerms(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    conflictRequestRef.current += 1;
    setLoading(false);
    setSubmitError(null);
    setSimilarNameMatches([]);
    setShowConflictComparison(false);
    setConflictCustomers([]);
    setDuplicateOverrideReason('');
    if (isEditMode && initialData) {
      setFormData(buildFormDataFromContact(initialData));
      setContactPersons(buildContactPersonsFromContact(initialData));
    } else {
      setFormData(buildInitialFormData());
      setContactPersons([createEmptyContactPerson()]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isEditMode, initialData]);

  useEffect(() => {
    if (!isOpen || !canAssignSalesAgent) return;
    let active = true;
    fetchSalesAgents()
      .then((agents) => {
        if (active) setSalesAgents(agents);
      })
      .catch((error) => console.error('Failed to load sales agents:', error));
    return () => {
      active = false;
    };
  }, [isOpen, canAssignSalesAgent]);

  useEffect(() => {
    const shouldLoadTeams = isCreatingProspect || (isEditMode && canAssignSalesAgent);
    if (!isOpen || !shouldLoadTeams) return;
    let active = true;
    setLoadingTeams(true);
    setTeamLoadError('');
    fetchProspectTeamOptions()
      .then((options) => {
        if (active) setTeams(options);
      })
      .catch((error: unknown) => {
        if (active) {
          const errorMessage = error instanceof Error ? error.message : '';
          const needsProspectCreateAccess = /forbidden: you do not have permission to add prospects/i.test(errorMessage);
          const teamError = needsProspectCreateAccess
            ? 'Daily Call Monitoring Dashboard or Customer Data access is required. Ask an administrator to enable View in System Access.'
            : errorMessage || 'Unable to load teams.';
          setTeamLoadError(teamError);
          addToast({
            type: 'error',
            title: 'Unable to load teams',
            description: needsProspectCreateAccess ? teamError : errorMessage || 'Team options may be unavailable until you refresh.',
          });
        }
      })
      .finally(() => {
        if (active) setLoadingTeams(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, isEditMode, isCreatingProspect, canAssignSalesAgent, addToast]);

  // Cleanup debounce timeout on unmount
  useEffect(() => {
    return () => {
      if (checkCompanyNameTimeoutRef.current) {
        clearTimeout(checkCompanyNameTimeoutRef.current);
      }
    };
  }, []);

  // Safe status options
  const statusOptions = (CustomerStatus && Object.keys(CustomerStatus).length > 0)
    ? Object.values(CustomerStatus)
    : ['Active', 'Inactive', 'Prospective', 'Blacklisted'];
  const editableStatusOptions = restrictProspectStatus
    ? statusOptions.filter((status) => String(status).toLowerCase() === String(CustomerStatus.PROSPECTIVE).toLowerCase())
    : statusOptions;

  if (!isOpen) return null;

  const handleAddContactPerson = () => {
      setContactPersons([...contactPersons, createEmptyContactPerson()]);
  };

  const handleRemoveContactPerson = (index: number) => {
      if (contactPersons.length === 1) return;
      const newPersons = [...contactPersons];
      newPersons.splice(index, 1);
      setContactPersons(newPersons);
  };

  const handleContactPersonChange = (index: number, field: keyof ContactPersonDraft, value: string) => {
      const newPersons = [...contactPersons];
      const fieldValue = field === 'name'
        ? value.replace(/[0-9]/g, '').replace(/\s{2,}/g, ' ')
        : value;
      newPersons[index] = { ...newPersons[index], [field]: fieldValue };
      setContactPersons(newPersons);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!validateForm()) {
      setSubmitCount((prev) => prev + 1);
      return;
    }
    setLoading(true);
    setSubmitError(null);
    try {
      const isDeleted = isEditMode ? !!initialData?.is_deleted : false;
      // Construct final object
      const fullContactPersons: ContactPerson[] = contactPersons.map((cp, idx) => ({
          ...cp,
          id: cp.id || initialData?.contactPersons?.[idx]?.id || `cp-${Date.now()}-${idx}`,
          enabled: true
      })) as ContactPerson[];

      const deliveryAddresses: string[] = Array.from(new Set<string>(
        (formData.deliveryAddresses || [formData.deliveryAddress || ''])
          .map((address) => String(address || '').trim())
          .filter(Boolean)
      ));
      const resolvedDeliveryAddress = deliveryAddresses[0] || (formData.address || '').trim();
      if (deliveryAddresses.length === 0 && resolvedDeliveryAddress) deliveryAddresses.push(resolvedDeliveryAddress);

      // Customer-level phone columns are VARCHAR(15). Contact-person mobiles can be longer
      // legacy values (lc_mobile is VARCHAR(225)). Keep the full value on contactPersons only.
      const primaryTelephone = fullContactPersons[0]?.telephone || '';
      const primaryMobile = fullContactPersons[0]?.mobile || '';
      const customerPhone = primaryTelephone.length <= 15 ? primaryTelephone : (isEditMode ? (initialData?.phone || '') : '');
      const customerMobile = primaryMobile.length <= 15 ? primaryMobile : (isEditMode ? (initialData?.mobile || '') : '');

      const newContact: Omit<Contact, 'id'> = {
        // Core Identifiers
        company: (formData.company || '').trim(),
        comment: formData.comment || '',
        customerSince: isEditMode ? (formData.customerSince || '') : (formData.customerSince || today),
        team: formData.team || '',
        // A staff member may create or edit a customer, but only a Master User
        // can choose who owns the account. Preserve an existing assignment on
        // staff edits and leave new records unassigned for their caller to own.
        salesman: canAssignSalesAgent ? (formData.salesman || '') : (isEditMode ? (initialData?.salesman || '') : ''),
        assignedAgentId: canAssignSalesAgent
          ? (formData.assignedAgentId || '')
          : (isEditMode ? (initialData?.assignedAgentId || '') : ''),
        referBy: formData.referBy || '',

        // Location
        address: formData.address || '',
        province: formData.province || '',
        city: formData.city || '',
        area: formData.area || '',
        deliveryAddress: resolvedDeliveryAddress,
        deliveryAddresses,

        // Financial / Legal
        tin: formData.tin || '',
        priceGroup: formData.priceGroup || 'vip 3',
        businessLine: formData.businessLine || '',
        terms: formData.terms || '',
        transactionType: formData.transactionType || '',
        vatType: isVatApplicableToTransactionType(formData.transactionType)
          ? resolveInvoiceVatType(formData.vatType)
          : (formData.vatType || DEFAULT_CUSTOMER_VAT_TYPE),
        vatPercentage: formData.vatPercentage || '12',

        // Dealership Specifics
        dealershipTerms: formData.dealershipTerms || '',
        dealershipSince: formData.dealershipSince || '',
        dealershipQuota: formData.dealershipQuota ?? 0,
        creditLimit: formData.creditLimit ?? 0,
        preferredBrand: formData.preferredBrand || '',

        // Status & Logic
        status:
          (formData.status as CustomerStatus) ||
          (((CustomerStatus && CustomerStatus.PROSPECTIVE) || 'Prospective') as CustomerStatus),
        verification: formData.verification || '',
        isHidden: !!formData.isHidden,
        debtType: (formData.debtType as any) || 'Good',
        duplicateOverrideReason: duplicateOverrideReason.trim(),

        // Nested Data
        contactPersons: fullContactPersons,

        // Legacy / UI Helper Fields
        name: fullContactPersons[0]?.name || 'Unknown Contact',
        title: fullContactPersons[0]?.position || '',
        email: fullContactPersons[0]?.email || '',
        phone: customerPhone.length <= 15 ? customerPhone : '',
        mobile: customerMobile.length <= 15 ? customerMobile : '',
        avatar: formData.avatar || `https://i.pravatar.cc/150?u=${Date.now()}`,
        recordImage: formData.recordImage || '',
        recordImagePosition: formData.recordImagePosition || '50,50',
        dealValue: formData.dealValue ?? 0,
        stage: (formData.stage as DealStage) || DealStage.NEW,
        lastContactDate: formData.lastContactDate || today,
        interactions: formData.interactions || [],
        comments: formData.comments || [],
        salesHistory: formData.salesHistory || [],
        topProducts: formData.topProducts || [],
        assignedAgent: formData.salesman || '',

        // Soft delete defaults
        is_deleted: isDeleted,
      };

      if (isEditMode && canAssignSalesAgent) {
        const selectedTeamId = teams.find((team) => team.name === formData.team)?.id;
        (newContact as Omit<Contact, 'id'> & { __salesTeamId?: number | null }).__salesTeamId =
          formData.team === ''
            ? null
            : selectedTeamId ?? (formData.team === initialData?.team ? Number(initialData?.teamId) || null : null);
      }

      if (!isEditMode && isCreatingProspect) {
        (newContact as Omit<Contact, 'id'> & { __salesTeamId?: number | null }).__salesTeamId =
          teams.find((team) => team.name === formData.team)?.id ?? null;
      }

      if (!isEditMode && similarNameMatches.length > 0 && duplicateOverrideReason.trim() === '') {
        setSubmitError('A matching or similar customer was found. Enter a reason before continuing.');
        setLoading(false);
        return;
      }
      const submission = await onSubmit(newContact);
      if (enableToasts) {
        const successToast = toastOverrides?.success;
        addToast({ 
          type: 'success', 
          title: successToast?.title ?? ((submission && 'pendingApproval' in submission && submission.pendingApproval) ? 'Duplicate prospect submitted' : (isEditMode ? 'Customer updated' : 'Customer created')),
          description: successToast?.description ?? ((submission && 'pendingApproval' in submission && submission.pendingApproval) ? 'It is waiting for Master User approval.' : (isEditMode ? 'Customer information has been updated successfully.' : 'New customer has been added to the database.')),
          durationMs: successToast?.durationMs ?? 4000,
        });
      }
      onClose();
    } catch (error) {
      console.error(error);
      const errorMessage = parseSupabaseError(error, 'customer');
      setSubmitError(errorMessage);
      if (enableToasts) {
        const errorToast = toastOverrides?.error;
        addToast({ 
          type: 'error', 
          title: errorToast?.title ?? (isEditMode ? 'Unable to update customer' : 'Unable to create customer'),
          description: errorToast?.description ?? errorMessage,
          durationMs: errorToast?.durationMs ?? 6000,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const checkCompanyName = async (company: string) => {
    const trimmed = company.trim();
    if (!trimmed) {
      setSimilarNameMatches([]);
      return;
    }
    setCheckingCompanyName(true);
    try {
      const matches = await fetchSimilarCustomerNames(trimmed, {
        ...formData,
        phone: contactPersons[0]?.telephone || '',
        mobile: contactPersons[0]?.mobile || '',
      }, isEditMode ? initialData?.id : undefined);
      setSimilarNameMatches(matches);
    } catch {
      // Name checks are advisory; the server-side uniqueness guard remains authoritative.
    } finally {
      setCheckingCompanyName(false);
    }
  };

  // Debounced wrapper: delays API call by 300ms to avoid multiple rapid requests when user tabs through fields
  const debouncedCheckCompanyName = (company: string) => {
    if (checkCompanyNameTimeoutRef.current) {
      clearTimeout(checkCompanyNameTimeoutRef.current);
    }
    checkCompanyNameTimeoutRef.current = setTimeout(() => {
      void checkCompanyName(company);
    }, 300);
  };

  const handleViewConflicts = async () => {
    const requestId = ++conflictRequestRef.current;
    setShowConflictComparison(true);
    setLoadingConflictCustomers(true);
    setConflictLoadError('');
    const results = await Promise.allSettled(similarNameMatches.map(match =>
      match.session_id ? fetchContactById(match.session_id) : Promise.resolve(null)
    ));
    if (requestId !== conflictRequestRef.current) return;
    const contacts = results.map(result => result.status === 'fulfilled' ? result.value : null);
    setConflictCustomers(contacts);
    if (contacts.some(contact => !contact)) {
      setConflictLoadError('Some customer details could not be loaded. Close this window and try again.');
    }
    setLoadingConflictCustomers(false);
  };

  const closeConflictComparison = () => {
    conflictRequestRef.current += 1;
    setShowConflictComparison(false);
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    const companyValidation = validateRequired(formData.company, 'a customer name');
    if (!companyValidation.isValid) errors.company = companyValidation.message;

    const primaryPerson = contactPersons[0];
    if (primaryPerson) {
      const emailValidation = validateOptionalEmail(primaryPerson.email);
      if (!emailValidation.isValid) errors.primaryEmail = emailValidation.message;

      const originalMobile =
        initialData?.contactPersons?.[0]?.mobile || initialData?.mobile || '';
      const originalTelephone =
        initialData?.contactPersons?.[0]?.telephone || initialData?.phone || '';
      const enforceMobileRules =
        !isEditMode || !phoneValueUnchanged(primaryPerson.mobile, originalMobile);
      const enforceTelephoneRules =
        !isEditMode || !phoneValueUnchanged(primaryPerson.telephone, originalTelephone);

      // Do not block edits (e.g. preferred brand) when legacy DB phones were already oversize.
      if (enforceMobileRules) {
        const phoneValidation = validateOptionalPhone(primaryPerson.mobile);
        if (!phoneValidation.isValid) errors.primaryMobile = phoneValidation.message;

        if (primaryPerson.mobile) {
          const mobileLengthValidation = validateMaxLength(primaryPerson.mobile, 'mobile number', 15);
          if (!mobileLengthValidation.isValid) errors.primaryMobile = mobileLengthValidation.message;
        }
      }

      if (enforceTelephoneRules && primaryPerson.telephone) {
        const telephoneLengthValidation = validateMaxLength(primaryPerson.telephone, 'telephone number', 15);
        if (!telephoneLengthValidation.isValid) errors.primaryTelephone = telephoneLengthValidation.message;
      }
    }

    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleBlur = (field: string, value: unknown) => {
    let message = '';
    if (field === 'company') {
      const result = validateRequired(value, 'a customer name');
      message = result.isValid ? '' : result.message;
    }
    if (field === 'primaryEmail') {
      const result = validateOptionalEmail(value);
      message = result.isValid ? '' : result.message;
    }
    if (field === 'primaryMobile') {
      const result = validateOptionalPhone(value);
      message = result.isValid ? '' : result.message;
    }
    if (field === 'primaryTelephone') {
      const normalized = String(value || '').trim();
      const result = normalized ? validateMaxLength(normalized, 'telephone number', 15) : { isValid: true, message: '' };
      message = result.isValid ? '' : result.message;
    }
    if (message || validationErrors[field]) {
      setValidationErrors((prev) => ({ ...prev, [field]: message }));
    }
  };

  const modal = (
    <>
      {/* Main AddContact Modal */}
    <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-4xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <h2 className="text-xl font-bold text-slate-800 dark:text-white">
            {title || (isEditMode ? 'Edit Customer' : 'Add New Customer')}
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form id="add-contact-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto custom-scrollbar p-6">
          <ValidationSummary
            errors={validationErrors}
            summaryKey={submitCount}
          />
          <div className="space-y-6">
              
              {/* Core Info */}
              <section>
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-3 border-b border-slate-100 dark:border-slate-800 pb-1">Customer Profile</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                       <div className="md:col-span-2">
                           <label className="label">Customer Name (Company) *</label>
                           <input
                             required
                             className={`input ${validationErrors.company ? 'border-rose-500' : ''}`}
                             value={formData.company}
                             onChange={e => setFormData({...formData, company: e.target.value})}
                             onBlur={e => {
                               handleBlur('company', e.target.value);
                               debouncedCheckCompanyName(e.target.value);
                             }}
                             placeholder="e.g. Acme Corp"
                           />
                           <FieldHelp
                             text="Enter the registered business name exactly as it appears on official documents."
                             example="Acme Corporation Inc."
                           />
                           {validationErrors.company && (
                             <div className="mt-1 text-xs text-rose-600">{validationErrors.company}</div>
                           )}
                           {similarNameMatches.length > 0 && (
                             <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950" role="status">
                               <div className="font-semibold">{checkingCompanyName ? 'Checking for customer conflicts…' : `${similarNameMatches.length} possible customer conflict${similarNameMatches.length === 1 ? '' : 's'} found.`}</div>
                               {!checkingCompanyName && (
                                 <button type="button" onClick={() => void handleViewConflicts()} className="mt-1 font-semibold text-amber-900 underline decoration-amber-500 underline-offset-2 hover:text-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600" aria-haspopup="dialog">
                                   View Conflicts
                                 </button>
                               )}
                               {!isEditMode && (
                                 <div className="mt-2">
                                   <label className="label normal-case">Reason for adding a separate record *</label>
                                   <textarea
                                     className="input"
                                     rows={2}
                                     value={duplicateOverrideReason}
                                     onChange={e => setDuplicateOverrideReason(e.target.value)}
                                     placeholder="e.g. Different contact number or different address"
                                     aria-label="Reason for adding a separate record"
                                   />
                                   <div className="mt-1 text-[11px] text-amber-800">Review the possible match before continuing.</div>
                                 </div>
                               )}
                             </div>
                           )}
                       </div>
                       <div>
                           <label className="label">Customer Since</label>
                           <div className="relative">
                             <input
                               type="text"
                               readOnly
                               aria-label="Customer Since"
                               className="input w-full"
                               value={formData.customerSince ? formatCustomerSince(formData.customerSince) : ''}
                               placeholder="SEP-09-26"
                             />
                             <input
                               type="date"
                               aria-label="Choose Customer Since date"
                               className="absolute inset-0 cursor-pointer opacity-0"
                               value={formData.customerSince}
                               onChange={e => setFormData({...formData, customerSince: e.target.value})}
                             />
                           </div>
                       </div>
                       <div>
                           <label className="label">Team</label>
                           {isCreatingProspect || (isEditMode && canAssignSalesAgent) ? (
                             <select
                               aria-label="Team"
                               className="input"
                               value={formData.team || ''}
                               onChange={e => setFormData({...formData, team: e.target.value})}
                               disabled={loadingTeams}
                             >
                               <option value="">
                                 {loadingTeams ? 'Loading teams…' : teamLoadError ? 'Teams unavailable' : 'Select a team'}
                               </option>
                               {formData.team && !teams.some((team) => team.name === formData.team) && (
                                 <option value={formData.team}>{formData.team}</option>
                               )}
                               {teams.map((team) => (
                                 <option key={team.id} value={team.name}>{team.name}</option>
                               ))}
                             </select>
                           ) : (
                             <input
                               className="input"
                               value={formData.team}
                               onChange={e => setFormData({...formData, team: e.target.value})}
                               readOnly={restrictProspectStatus}
                               aria-readonly={restrictProspectStatus}
                             />
                           )}
                           {isCreatingProspect && teamLoadError && (
                             <p className="mt-1 text-xs text-red-600" role="alert">{teamLoadError}</p>
                           )}
                       </div>
                       {canAssignSalesAgent && (
                           <div>
                               <label className="label">Sales Agent</label>
                               <select
                                 aria-label="Sales Agent"
                                 className="input"
                                 value={formData.assignedAgentId || ''}
                                 onChange={(event) => {
                                   const assignedAgentId = event.target.value;
                                   const salesman = salesAgents.find((agent) => agent.id === assignedAgentId)?.full_name || '';
                                   setFormData({ ...formData, assignedAgentId, salesman });
                                 }}
                               >
                                 <option value="">-- No Agent --</option>
                                 {salesAgents.map((agent) => (
                                   <option key={agent.id} value={agent.id}>{agent.full_name}</option>
                                 ))}
                               </select>
                           </div>
                       )}
                       <div>
                           <label className="label">Source{isCreatingProspect ? ' *' : ''}</label>
                           <input
                             aria-label="Source"
                             className="input"
                             required={isCreatingProspect}
                             value={formData.referBy}
                             placeholder={isCreatingProspect ? 'Google Search' : ''}
                             onChange={e => setFormData({...formData, referBy: e.target.value})}
                           />
                           {isCreatingProspect && <p className="mt-1 text-xs text-slate-500">Your staff name is added automatically when saved.</p>}
                       </div>
                  </div>
                  <div className="mt-4 max-w-sm"><RecordImagePicker value={formData.recordImage} position={formData.recordImagePosition} onChange={(recordImage) => setFormData((current) => ({ ...current, recordImage }))} onPositionChange={(recordImagePosition) => setFormData((current) => ({ ...current, recordImagePosition }))} preserveOriginal={isCreatingProspect} label="Customer / Prospect image" /></div>
              </section>

              {/* Address */}
              <section>
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-3 border-b border-slate-100 dark:border-slate-800 pb-1">Location</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="md:col-span-3">
                          <label className="label">Address (Street/Bldg)</label>
                          <input className="input" value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} onBlur={() => debouncedCheckCompanyName(formData.company || '')} />
                      </div>
                      <div>
                          <label className="label">Province</label>
                          <input className="input" value={formData.province} onChange={e => setFormData({...formData, province: e.target.value})} />
                      </div>
                      <div>
                          <label className="label">City</label>
                          <input className="input" value={formData.city} onChange={e => setFormData({...formData, city: e.target.value})} />
                      </div>
                      <div>
                          <label className="label">Area</label>
                          <input className="input" value={formData.area} onChange={e => setFormData({...formData, area: e.target.value})} />
                      </div>
                      <div className="md:col-span-3">
                          <label className="label">Delivery Addresses</label>
                          <div className="space-y-2">
                            {(formData.deliveryAddresses || [formData.deliveryAddress || '']).map((deliveryAddress, index, addresses) => (
                              <div key={index} className="flex gap-2">
                                <input
                                  className="input"
                                  value={deliveryAddress}
                                  onChange={e => {
                                    const next = [...addresses];
                                    next[index] = e.target.value;
                                    setFormData({ ...formData, deliveryAddresses: next, deliveryAddress: next[0] || '' });
                                  }}
                                  placeholder="Delivery address"
                                />
                                {addresses.length > 1 && <button type="button" aria-label="Remove delivery address" onClick={() => {
                                  const next = addresses.filter((_, itemIndex) => itemIndex !== index);
                                  setFormData({ ...formData, deliveryAddresses: next, deliveryAddress: next[0] || '' });
                                }} className="btn-secondary px-3"><Trash2 className="h-4 w-4" /></button>}
                              </div>
                            ))}
                            <button type="button" onClick={() => setFormData({ ...formData, deliveryAddresses: [...(formData.deliveryAddresses || [formData.deliveryAddress || '']), ''] })} className="btn-secondary inline-flex items-center gap-1 px-3 py-2 text-xs"><Plus className="h-4 w-4" />Add address</button>
                          </div>
                      </div>
                  </div>
              </section>

               {/* Business Info */}
               <section>
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-3 border-b border-slate-100 dark:border-slate-800 pb-1">Business Details</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div>
                          <label className="label">TIN</label>
                          <input className="input" value={formData.tin} onChange={e => setFormData({...formData, tin: e.target.value})} />
                      </div>
                      <div>
                          <label className="label">Price Group</label>
                          <select className="input" value={formData.priceGroup} onChange={e => setFormData({...formData, priceGroup: e.target.value})}>
                              {WRITABLE_PRICING_GROUP_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                          </select>
                      </div>
                      <div>
                          <label className="label">Business Line</label>
                          <input className="input" value={formData.businessLine} onChange={e => setFormData({...formData, businessLine: e.target.value})} />
                      </div>
                      <div>
                          <label className="label">Terms</label>
                          <SearchableSelect
                            value={String(formData.terms || '')}
                            options={paymentTermOptions}
                            onChange={(terms) => setFormData(prev => ({ ...prev, terms }))}
                            loading={loadingPaymentTerms}
                            placeholder="Select terms"
                            searchPlaceholder="Search terms..."
                            emptyMessage="No terms found. Add them in Maintenance > Payment Terms."
                          />
                      </div>
                      <div>
                          <label className="label">Transaction Type</label>
                          <select
                            className="input"
                            value={formData.transactionType}
                            onChange={e => {
                              const transactionType = e.target.value;
                              const switchedToInvoice = isVatApplicableToTransactionType(transactionType)
                                && !isVatApplicableToTransactionType(formData.transactionType);
                              setFormData({
                                ...formData,
                                transactionType,
                                // Invoice customers are VAT Inclusive at 12% by default.
                                ...(switchedToInvoice
                                  ? { vatType: DEFAULT_INVOICE_VAT_TYPE, vatPercentage: DEFAULT_INVOICE_VAT_PERCENTAGE }
                                  : {}),
                              });
                            }}
                          >
                            <option value="">Select transaction type</option>
                            {TRANSACTION_TYPE_OPTIONS.map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                          </select>
                      </div>
                      <div>
                          <label className="label">VAT Type</label>
                          {isVatApplicable ? (
                            <select className="input" value={resolveInvoiceVatType(formData.vatType)} onChange={e => setFormData({...formData, vatType: e.target.value as CustomerVatType})}>
                                {INVOICE_VAT_TYPES.map((vatType) => (
                                  <option key={vatType} value={vatType}>{vatType}</option>
                                ))}
                            </select>
                          ) : (
                            <input className="input" value={VAT_NOT_APPLICABLE_LABEL} disabled aria-label="VAT Type" />
                          )}
                      </div>
                      <div>
                          <label className="label">VAT %</label>
                          <input
                            className="input"
                            value={isVatApplicable ? formData.vatPercentage : VAT_NOT_APPLICABLE_LABEL}
                            disabled={!isVatApplicable}
                            onChange={e => setFormData({...formData, vatPercentage: e.target.value})}
                          />
                      </div>
                  </div>
              </section>

              {/* Dealership Info */}
               <section>
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-3 border-b border-slate-100 dark:border-slate-800 pb-1">Dealership & Status</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                       <div>
                          <label className="label">Dealership Terms</label>
                          <input className="input" value={formData.dealershipTerms} onChange={e => setFormData({...formData, dealershipTerms: e.target.value})} />
                      </div>
                      <div>
                          <label className="label">Dealership Since</label>
                          <input type="date" className="input" value={formData.dealershipSince} onChange={e => setFormData({...formData, dealershipSince: e.target.value})} />
                      </div>
                       <div>
                          <label className="label">Quota</label>
                          <input type="number" className="input" value={formData.dealershipQuota} onChange={e => setFormData({...formData, dealershipQuota: Number(e.target.value)})} />
                      </div>
                      <div>
                          <label className="label">Credit Limit</label>
                          <input type="number" className="input" value={formData.creditLimit} onChange={e => setFormData({...formData, creditLimit: Number(e.target.value)})} />
                      </div>
                      <div>
                          <label className="label">Preferred Brand</label>
                          <select
                            aria-label="Preferred Brand"
                            className="input"
                            value={formData.preferredBrand || ''}
                            onChange={e => setFormData({ ...formData, preferredBrand: e.target.value as CustomerPreferredBrand | '' })}
                          >
                            <option value="">Select preferred brand</option>
                            {CUSTOMER_PREFERRED_BRANDS.map((brand) => (
                              <option key={brand} value={brand}>{brand}</option>
                            ))}
                          </select>
                      </div>
                      
                      {isEditMode ? (
                        <div>
                            <label className="label">Status</label>
                            <select aria-label="Status" className="input" value={formData.status} onChange={e => {
                              const status = e.target.value as CustomerStatus;
                              setFormData((current) => ({
                                ...current,
                                status,
                                debtType: status === CustomerStatus.BLACKLISTED ? 'Bad' : 'Good',
                              }));
                            }}>
                               {editableStatusOptions.map(s => <option key={s} value={s}>{s}</option>)}
                            </select>
                        </div>
                      ) : (
                        <div>
                            <label className="label">Status</label>
                            <div className="input flex items-center bg-slate-50 text-slate-600 text-sm cursor-not-allowed select-none">
                              {formData.verification === 'Verified'
                                ? 'Verified Prospect'
                                : formData.verification === 'Pending Verification'
                                  ? 'Pending Verification'
                                  : 'Prospective'}
                            </div>
                        </div>
                      )}
                      <div>
                          <label className="label">Debt Type</label>
                          <select aria-label="Debt Type" className="input" value={formData.debtType} disabled={restrictProspectStatus} onChange={e => {
                            const debtType = e.target.value as 'Good' | 'Bad';
                            setFormData((current) => ({
                              ...current,
                              debtType,
                              status: debtType === 'Bad'
                                ? CustomerStatus.BLACKLISTED
                                : current.status === CustomerStatus.BLACKLISTED
                                  ? CustomerStatus.ACTIVE
                                  : current.status,
                            }));
                          }}>
                             <option value="Good">Good</option>
                             <option value="Bad">Bad</option>
                          </select>
                      </div>

                      <div className="col-span-2 flex items-end">
                           <button 
                                type="button"
                                onClick={() => setFormData({...formData, isHidden: !formData.isHidden})}
                                className={`w-full py-2.5 rounded-lg flex items-center justify-center gap-2 transition-colors border ${
                                    formData.isHidden 
                                    ? 'bg-slate-100 border-slate-200 text-slate-500' 
                                    : 'bg-emerald-50 border-emerald-200 text-emerald-600'
                                }`}
                            >
                                {formData.isHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                <span className="text-sm font-bold">{formData.isHidden ? 'Hidden' : 'Visible'}</span>
                           </button>
                      </div>
                  </div>
              </section>

              {/* Contact Persons */}
              <section>
                   <div className="flex items-center justify-between mb-3 border-b border-slate-100 dark:border-slate-800 pb-1">
                        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide">Contact Persons</h3>
                        <button type="button" onClick={handleAddContactPerson} className="text-xs text-brand-blue font-bold flex items-center gap-1 hover:underline">
                            <Plus className="w-3 h-3" /> Add Person
                        </button>
                   </div>
                   
                   <div className="space-y-4">
                       {contactPersons.map((person, idx) => (
                           <div key={idx} className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl relative group border border-slate-100 dark:border-slate-800">
                               {!preventContactPersonRemoval && <button
                                    type="button" 
                                    onClick={() => handleRemoveContactPerson(idx)} 
                                    className="absolute right-2 top-2 text-slate-400 hover:text-rose-500 opacity-0 group-hover:opacity-100 transition-opacity"
                                >
                                   <Trash2 className="w-4 h-4" />
                               </button>}
                               <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                   <div>
                                       <label className="label">Name</label>
                                       <input className="input" value={person.name} onChange={e => handleContactPersonChange(idx, 'name', e.target.value)} placeholder="Full Name" />
                                   </div>
                                   <div>
                                       <label className="label">Position</label>
                                       <input className="input" value={person.position} onChange={e => handleContactPersonChange(idx, 'position', e.target.value)} placeholder="Role" />
                                   </div>
                                   <div>
                                       <label className="label">Birthday</label>
                                       <input type="date" className="input" value={person.birthday} onChange={e => handleContactPersonChange(idx, 'birthday', e.target.value)} />
                                   </div>
                                   <div>
                                       <label className="label">Mobile</label>
                                       <input
                                         className={`input ${idx === 0 && validationErrors.primaryMobile ? 'border-rose-500' : ''}`}
                                         value={person.mobile}
                                         onChange={e => handleContactPersonChange(idx, 'mobile', e.target.value)}
                                         onBlur={e => {
                                           if (idx !== 0) return;
                                           handleBlur('primaryMobile', e.target.value);
                                           debouncedCheckCompanyName(formData.company || '');
                                         }}
                                       />
                                       {idx === 0 && validationErrors.primaryMobile && (
                                         <div className="mt-1 text-xs text-rose-600">{validationErrors.primaryMobile}</div>
                                       )}
                                   </div>
                                   <div>
                                       <label className="label">Telephone</label>
                                       <input
                                         className={`input ${idx === 0 && validationErrors.primaryTelephone ? 'border-rose-500' : ''}`}
                                         value={person.telephone}
                                         onChange={e => handleContactPersonChange(idx, 'telephone', e.target.value)}
                                         onBlur={e => idx === 0 && handleBlur('primaryTelephone', e.target.value)}
                                       />
                                       {idx === 0 && validationErrors.primaryTelephone && (
                                         <div className="mt-1 text-xs text-rose-600">{validationErrors.primaryTelephone}</div>
                                       )}
                                   </div>
                                   <div>
                                       <label className="label">Email</label>
                                       <input
                                         className={`input ${idx === 0 && validationErrors.primaryEmail ? 'border-rose-500' : ''}`}
                                         value={person.email}
                                         onChange={e => handleContactPersonChange(idx, 'email', e.target.value)}
                                         onBlur={e => idx === 0 && handleBlur('primaryEmail', e.target.value)}
                                       />
                                       {idx === 0 && validationErrors.primaryEmail && (
                                         <div className="mt-1 text-xs text-rose-600">{validationErrors.primaryEmail}</div>
                                       )}
                                   </div>
                               </div>
                           </div>
                       ))}
                   </div>
              </section>

          </div>

          <style>{`
            .label {
                display: block;
                font-size: 0.75rem;
                font-weight: 700;
                color: #64748b;
                margin-bottom: 0.25rem;
                text-transform: uppercase;
            }
            .dark .label { color: #94a3b8; }
            .input {
              width: 100%;
              background-color: rgb(248 250 252);
              border: 1px solid rgb(226 232 240);
              border-radius: 0.5rem;
              padding: 0.5rem 0.75rem;
              font-size: 0.875rem;
              color: rgb(30 41 59);
              outline: none;
              transition: all 0.2s;
            }
            .dark .input {
              background-color: rgb(30 41 59);
              border-color: rgb(51 65 85);
              color: white;
            }
            .input:focus {
              border-color: #0F5298;
              box-shadow: 0 0 0 1px #0F5298;
            }
          `}</style>
        </form>
        
        {/* Footer Actions */}
        <div className="flex gap-3 p-6 border-t border-slate-100 dark:border-slate-800 shrink-0">
            <button 
              type="button" 
              onClick={onClose}
              className="flex-1 px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg font-bold text-sm transition-colors"
            >
              Cancel
            </button>
            <div className="flex-1 flex flex-col gap-2">
              {submitError && (
                <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {submitError}
                </div>
              )}
              <button
                type="submit"
                form="add-contact-form"
                disabled={loading}
                className="w-full px-4 py-2.5 bg-brand-blue hover:bg-blue-700 text-white rounded-lg font-bold text-sm transition-colors flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : (submitLabel || (isEditMode ? 'Update Customer' : 'Save Customer'))}
              </button>
            </div>
        </div>

      </div>
    </div>

      <DuplicateApprovalModal
        isOpen={showDuplicateApprovalModal}
        onClose={() => setShowDuplicateApprovalModal(false)}
        duplicates={pendingDuplicates}
        onApprove={async (duplicateId, action) => {
          try {
            const endpoint = action === 'merge' 
              ? `/api/duplicate-requests/${duplicateId}/approve`
              : `/api/duplicate-requests/${duplicateId}/reject`;
            
            const response = await fetch(endpoint, { method: 'POST' });
            if (response.ok) {
              addToast({
                title: 'Success',
                description: `Duplicate ${action === 'merge' ? 'approved' : 'rejected'} successfully`,
                type: 'success',
              });
              setPendingDuplicates(pendingDuplicates.filter(d => d.id !== duplicateId));
            }
          } catch (error) {
            addToast({
              title: 'Error',
              description: 'Failed to process duplicate approval',
              type: 'error',
            });
          }
        }}
        snoozeEnabled={true}
        onSnooze={async (duration) => {
          // Implementation for snooze functionality
        }}
      />
      {showConflictComparison && (
        <div className="fixed inset-0 z-[2100] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6" onMouseDown={event => { if (event.target === event.currentTarget) closeConflictComparison(); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="prospect-conflict-title" className="flex max-h-[92dvh] w-full max-w-7xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Customer conflict review</p>
                <h2 id="prospect-conflict-title" className="mt-1 text-lg font-bold text-slate-950 dark:text-white">Compare customer details</h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Review the submitted prospect beside each possible existing customer.</p>
              </div>
              <button type="button" onClick={closeConflictComparison} aria-label="Close conflict comparison" className="rounded-md p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
            </header>
            <div className="overflow-auto p-4 sm:p-5">
              {loadingConflictCustomers ? <p role="status" className="py-8 text-center text-sm text-slate-600">Loading customer details…</p> : (
                <>
                  {conflictLoadError && <p role="alert" className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{conflictLoadError}</p>}
                  {similarNameMatches.map((match, index) => {
                    const submitted: Partial<Contact> = {
                      ...formData,
                      company: String(formData.company || '').trim(),
                      salesman: String(formData.salesman || ''),
                      contactPersons: contactPersons.map((person, personIndex) => ({ ...person, id: person.id || `submitted-${personIndex}`, enabled: person.enabled ?? true })),
                      email: contactPersons[0]?.email || '',
                      phone: contactPersons[0]?.telephone || '',
                      mobile: contactPersons[0]?.mobile || '',
                      duplicateOverrideReason,
                    } as Partial<Contact>;
                    const existing = conflictCustomers[index];
                    return (
                      <section key={`${match.session_id || match.company}-${index}`} className="mb-5 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                        <div className="grid min-w-[640px] grid-cols-[minmax(120px,0.55fr)_repeat(2,minmax(240px,1fr))] border-b border-slate-200 bg-slate-50 text-sm font-semibold dark:border-slate-700 dark:bg-slate-800">
                          <div className="px-3 py-3 text-slate-500">Field</div>
                          <div className="border-l border-slate-200 px-3 py-3 dark:border-slate-700">Submitted · {submitted.company || 'New prospect'}</div>
                          <div className="border-l border-slate-200 px-3 py-3 dark:border-slate-700">Existing · {existing?.company || match.company}{match.is_blacklisted ? ' · Do Not Contact' : ''}</div>
                        </div>
                        <div className="min-w-[640px] divide-y divide-slate-100 dark:divide-slate-800">
                          {conflictComparisonFields.map(([label, getValue]) => {
                            const submittedValue = comparisonText(getValue(submitted));
                            const existingValue = existing ? comparisonText(getValue(existing)) : 'Details unavailable';
                            const differs = submittedValue !== existingValue;
                            return (
                              <div key={label} className="grid grid-cols-[minmax(120px,0.55fr)_repeat(2,minmax(240px,1fr))] text-sm">
                                <div className="bg-slate-50 px-3 py-2 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{label}</div>
                                <div className={`min-w-0 whitespace-pre-wrap break-words border-l border-slate-100 px-3 py-2 dark:border-slate-800 ${differs ? 'bg-amber-50/70 dark:bg-amber-950/20' : ''}`}>{submittedValue}</div>
                                <div className={`min-w-0 whitespace-pre-wrap break-words border-l border-slate-100 px-3 py-2 dark:border-slate-800 ${differs ? 'bg-amber-50/70 dark:bg-amber-950/20' : ''}`}>{existingValue}</div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="border-t border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">Matched on: {match.matched_fields?.length ? match.matched_fields.join(', ') : 'customer duplicate review rules'}.</div>
                      </section>
                    );
                  })}
                </>
              )}
            </div>
            <footer className="flex justify-end border-t border-slate-200 px-5 py-3 dark:border-slate-700"><button type="button" onClick={closeConflictComparison} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:bg-slate-100 dark:text-slate-900">Back to prospect</button></footer>
          </section>
        </div>
      )}
    </>
  );

  if (typeof document === 'undefined' || !document.body) return null;
  return createPortal(modal, document.body);
};

export default AddContactModal;
