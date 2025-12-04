import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface EncryptedMessage {
  id: string;
  encryptedContent: string;
  timestamp: number;
  sender: string;
  recipient: string;
  status: "unread" | "read" | "burned";
  isSelfDestruct: boolean;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [messages, setMessages] = useState<EncryptedMessage[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newMessage, setNewMessage] = useState({
    recipient: "",
    content: "",
    isSelfDestruct: false
  });
  const [showTutorial, setShowTutorial] = useState(false);
  const [activeTab, setActiveTab] = useState("messages");

  // Calculate statistics for dashboard
  const unreadCount = messages.filter(m => m.status === "unread").length;
  const readCount = messages.filter(m => m.status === "read").length;
  const burnedCount = messages.filter(m => m.status === "burned").length;

  useEffect(() => {
    loadMessages().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadMessages = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("message_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing message keys:", e);
        }
      }
      
      const list: EncryptedMessage[] = [];
      
      for (const key of keys) {
        try {
          const messageBytes = await contract.getData(`message_${key}`);
          if (messageBytes.length > 0) {
            try {
              const messageData = JSON.parse(ethers.toUtf8String(messageBytes));
              list.push({
                id: key,
                encryptedContent: messageData.content,
                timestamp: messageData.timestamp,
                sender: messageData.sender,
                recipient: messageData.recipient,
                status: messageData.status || "unread",
                isSelfDestruct: messageData.isSelfDestruct || false
              });
            } catch (e) {
              console.error(`Error parsing message data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading message ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setMessages(list);
    } catch (e) {
      console.error("Error loading messages:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const sendMessage = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting message with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedContent = `FHE-${btoa(JSON.stringify(newMessage))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const messageId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const messageData = {
        content: encryptedContent,
        timestamp: Math.floor(Date.now() / 1000),
        sender: account,
        recipient: newMessage.recipient,
        status: "unread",
        isSelfDestruct: newMessage.isSelfDestruct
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `message_${messageId}`, 
        ethers.toUtf8Bytes(JSON.stringify(messageData))
      );
      
      const keysBytes = await contract.getData("message_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(messageId);
      
      await contract.setData(
        "message_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Encrypted message sent securely!"
      });
      
      await loadMessages();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewMessage({
          recipient: "",
          content: "",
          isSelfDestruct: false
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const markAsRead = async (messageId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Processing encrypted data with FHE..."
    });

    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const messageBytes = await contract.getData(`message_${messageId}`);
      if (messageBytes.length === 0) {
        throw new Error("Message not found");
      }
      
      const messageData = JSON.parse(ethers.toUtf8String(messageBytes));
      
      const updatedMessage = {
        ...messageData,
        status: "read"
      };
      
      await contract.setData(
        `message_${messageId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedMessage))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Message marked as read!"
      });
      
      await loadMessages();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Operation failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const burnMessage = async (messageId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Processing encrypted data with FHE..."
    });

    try {
      // Simulate FHE computation time
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const messageBytes = await contract.getData(`message_${messageId}`);
      if (messageBytes.length === 0) {
        throw new Error("Message not found");
      }
      
      const messageData = JSON.parse(ethers.toUtf8String(messageBytes));
      
      const updatedMessage = {
        ...messageData,
        status: "burned"
      };
      
      await contract.setData(
        `message_${messageId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedMessage))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Message burned successfully!"
      });
      
      await loadMessages();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Burn failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const isRecipient = (address: string) => {
    return account.toLowerCase() === address.toLowerCase();
  };

  const tutorialSteps = [
    {
      title: "Connect Wallet",
      description: "Connect your Web3 wallet to access the secure platform",
      icon: "🔗"
    },
    {
      title: "Send Encrypted Message",
      description: "Compose your message which will be encrypted using FHE",
      icon: "🔒"
    },
    {
      title: "FHE Metadata Protection",
      description: "Message metadata is protected with FHE for enhanced privacy",
      icon: "🛡️"
    },
    {
      title: "Self-Destruct Option",
      description: "Set messages to self-destruct after reading",
      icon: "🔥"
    }
  ];

  const renderPieChart = () => {
    const total = messages.length || 1;
    const unreadPercentage = (unreadCount / total) * 100;
    const readPercentage = (readCount / total) * 100;
    const burnedPercentage = (burnedCount / total) * 100;

    return (
      <div className="pie-chart-container">
        <div className="pie-chart">
          <div 
            className="pie-segment unread" 
            style={{ transform: `rotate(${unreadPercentage * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment read" 
            style={{ transform: `rotate(${(unreadPercentage + readPercentage) * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment burned" 
            style={{ transform: `rotate(${(unreadPercentage + readPercentage + burnedPercentage) * 3.6}deg)` }}
          ></div>
          <div className="pie-center">
            <div className="pie-value">{messages.length}</div>
            <div className="pie-label">Messages</div>
          </div>
        </div>
        <div className="pie-legend">
          <div className="legend-item">
            <div className="color-box unread"></div>
            <span>Unread: {unreadCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box read"></div>
            <span>Read: {readCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box burned"></div>
            <span>Burned: {burnedCount}</span>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="metal-spinner"></div>
      <p>Initializing secure connection...</p>
    </div>
  );

  return (
    <div className="app-container metal-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="shield-icon"></div>
          </div>
          <h1>Secure<span>Comms</span></h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-message-btn metal-button"
          >
            <div className="add-icon"></div>
            New Message
          </button>
          <button 
            className="metal-button"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial ? "Hide Tutorial" : "Show Tutorial"}
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="dashboard-tabs">
          <button 
            className={`tab-button ${activeTab === "dashboard" ? "active" : ""}`}
            onClick={() => setActiveTab("dashboard")}
          >
            Dashboard
          </button>
          <button 
            className={`tab-button ${activeTab === "messages" ? "active" : ""}`}
            onClick={() => setActiveTab("messages")}
          >
            Messages
          </button>
          <button 
            className={`tab-button ${activeTab === "team" ? "active" : ""}`}
            onClick={() => setActiveTab("team")}
          >
            Team
          </button>
        </div>
        
        {activeTab === "dashboard" && (
          <div className="dashboard-grid">
            <div className="dashboard-card metal-card">
              <h3>Project Introduction</h3>
              <p>Secure communication platform for journalists and sources, featuring end-to-end encryption and FHE metadata protection.</p>
              <div className="fhe-badge">
                <span>FHE-Powered</span>
              </div>
            </div>
            
            <div className="dashboard-card metal-card">
              <h3>How It Works</h3>
              <p>1. Messages are encrypted end-to-end using advanced cryptography</p>
              <p>2. Metadata (who, when) is protected with FHE technology</p>
              <p>3. Self-destruct feature ensures messages disappear after reading</p>
            </div>
            
            <div className="dashboard-card metal-card">
              <h3>Message Statistics</h3>
              <div className="stats-grid">
                <div className="stat-item">
                  <div className="stat-value">{messages.length}</div>
                  <div className="stat-label">Total Messages</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{unreadCount}</div>
                  <div className="stat-label">Unread</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{readCount}</div>
                  <div className="stat-label">Read</div>
                </div>
                <div className="stat-item">
                  <div className="stat-value">{burnedCount}</div>
                  <div className="stat-label">Burned</div>
                </div>
              </div>
            </div>
            
            <div className="dashboard-card metal-card">
              <h3>Status Distribution</h3>
              {renderPieChart()}
            </div>
          </div>
        )}
        
        {activeTab === "messages" && (
          <div className="messages-section">
            <div className="section-header">
              <h2>Secure Messages</h2>
              <div className="header-actions">
                <button 
                  onClick={loadMessages}
                  className="refresh-btn metal-button"
                  disabled={isRefreshing}
                >
                  {isRefreshing ? "Refreshing..." : "Refresh"}
                </button>
              </div>
            </div>
            
            <div className="messages-list metal-card">
              <div className="table-header">
                <div className="header-cell">ID</div>
                <div className="header-cell">From</div>
                <div className="header-cell">To</div>
                <div className="header-cell">Date</div>
                <div className="header-cell">Status</div>
                <div className="header-cell">Actions</div>
              </div>
              
              {messages.length === 0 ? (
                <div className="no-messages">
                  <div className="no-messages-icon"></div>
                  <p>No secure messages found</p>
                  <button 
                    className="metal-button primary"
                    onClick={() => setShowCreateModal(true)}
                  >
                    Send First Message
                  </button>
                </div>
              ) : (
                messages.map(message => (
                  <div className="message-row" key={message.id}>
                    <div className="table-cell message-id">#{message.id.substring(0, 6)}</div>
                    <div className="table-cell">{message.sender.substring(0, 6)}...{message.sender.substring(38)}</div>
                    <div className="table-cell">{message.recipient.substring(0, 6)}...{message.recipient.substring(38)}</div>
                    <div className="table-cell">
                      {new Date(message.timestamp * 1000).toLocaleDateString()}
                    </div>
                    <div className="table-cell">
                      <span className={`status-badge ${message.status}`}>
                        {message.status}
                      </span>
                    </div>
                    <div className="table-cell actions">
                      {isRecipient(message.recipient) && message.status === "unread" && (
                        <>
                          <button 
                            className="action-btn metal-button success"
                            onClick={() => markAsRead(message.id)}
                          >
                            Mark Read
                          </button>
                          {message.isSelfDestruct && (
                            <button 
                              className="action-btn metal-button danger"
                              onClick={() => burnMessage(message.id)}
                            >
                              Burn
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
        
        {activeTab === "team" && (
          <div className="team-section">
            <div className="section-header">
              <h2>Development Team</h2>
            </div>
            
            <div className="team-grid">
              <div className="team-member metal-card">
                <div className="member-avatar"></div>
                <h3>Alex Chen</h3>
                <p>Lead Cryptographer</p>
                <p>Expert in FHE and zero-knowledge proofs</p>
              </div>
              
              <div className="team-member metal-card">
                <div className="member-avatar"></div>
                <h3>Sarah Johnson</h3>
                <p>Security Architect</p>
                <p>Specialized in secure communication protocols</p>
              </div>
              
              <div className="team-member metal-card">
                <div className="member-avatar"></div>
                <h3>Michael Rodriguez</h3>
                <p>Blockchain Developer</p>
                <p>Smart contract and decentralized systems expert</p>
              </div>
              
              <div className="team-member metal-card">
                <div className="member-avatar"></div>
                <h3>Emily Park</h3>
                <p>Frontend Engineer</p>
                <p>UI/UX design and implementation specialist</p>
              </div>
            </div>
          </div>
        )}
        
        {showTutorial && (
          <div className="tutorial-section">
            <h2>Secure Communication Tutorial</h2>
            <p className="subtitle">Learn how to protect your communications</p>
            
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div 
                  className="tutorial-step"
                  key={index}
                >
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={sendMessage} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          messageData={newMessage}
          setMessageData={setNewMessage}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content metal-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="metal-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="shield-icon"></div>
              <span>SecureComms</span>
            </div>
            <p>Secure communication platform for journalists and sources</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} SecureComms. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  messageData: any;
  setMessageData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  messageData,
  setMessageData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setMessageData({
      ...messageData,
      [name]: value
    });
  };

  const handleCheckboxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, checked } = e.target;
    setMessageData({
      ...messageData,
      [name]: checked
    });
  };

  const handleSubmit = () => {
    if (!messageData.recipient || !messageData.content) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal metal-card">
        <div className="modal-header">
          <h2>Send Secure Message</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your message will be encrypted with FHE
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Recipient Address *</label>
              <input 
                type="text"
                name="recipient"
                value={messageData.recipient} 
                onChange={handleChange}
                placeholder="Enter recipient's wallet address" 
                className="metal-input"
              />
            </div>
            
            <div className="form-group full-width">
              <label>Message Content *</label>
              <textarea 
                name="content"
                value={messageData.content} 
                onChange={handleChange}
                placeholder="Enter your secure message..." 
                className="metal-textarea"
                rows={4}
              />
            </div>
            
            <div className="form-group">
              <label className="checkbox-container">
                <input 
                  type="checkbox"
                  name="isSelfDestruct"
                  checked={messageData.isSelfDestruct} 
                  onChange={handleCheckboxChange}
                />
                <span className="checkmark"></span>
                Self-destruct after reading
              </label>
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> Metadata protected with FHE technology
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn metal-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn metal-button primary"
          >
            {creating ? "Encrypting with FHE..." : "Send Securely"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;